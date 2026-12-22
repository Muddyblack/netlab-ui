"""Where netlab lives — read and configure the netlab install the backend drives.

The backend ships without netlab/ansible, so it must be pointed at an install
(on PATH, a pipx env, or a separate virtualenv). This endpoint backs the
Settings UI (set the path) and the Info tab (show the resolved environment).

* ``GET  /api/environment/netlab`` — the resolved environment + version/providers
* ``PUT  /api/environment/netlab`` — set/clear the configured path (validated)
* ``GET  /api/environment/container`` — self-checks of the containerized UI's
  ``docker run`` setup (empty outside a container)
* ``GET  /api/environment/host`` — preflight checks for deploying from this host
  (netlab, containerlab sudo-less setup, Docker access, workspace)
* ``GET  /api/environment/setup`` (+ ``/setup/stream``, ``/setup/box-recipe``) —
  netlab's own setup helpers: ``netlab test``, ``install``, ``clab build``,
  ``libvirt config``
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from netlab_ui import config
from netlab_ui.app.contract.responses import (
    ContainerDiagnostics,
    HostDiagnostics,
    NetlabEnvironment,
    SetNetlabPathRequest,
)
from netlab_ui.app.lab.common import SSE_HEADERS
from netlab_ui.services import container_env, host, host_env
from netlab_ui.services.netlab import location, managed, runner, setup, versions
from netlab_ui.services.netlab.logfmt import LineFilter

router = APIRouter(prefix="/api/environment", tags=["environment"])


def _warnings(info: dict, version: str | None, netsim: dict | None, tool_env: dict[str, str]) -> list[str]:
    """Plain-language explanations of the mismatches that make netlab misbehave."""
    result = []
    netsim_version = (netsim or {}).get("version")
    cli, package = versions.parse_version(version or ""), versions.parse_version(netsim_version or "")
    if cli and package and cli[:2] != package[:2]:
        result.append(
            f"The netlab command reports {version.strip()} but the netsim package it imports is {netsim_version} "
            f"({netsim['packageDir']}). A different install is being imported: check the PYTHONPATH and PATH "
            "netlab runs with (config file [tools.env], or Settings below)."
        )
    elif info["found"] and info["source"] != "config" and info.get("binPath") and version:
        supported = versions.version_at_least(version)
        if supported is False and location.on_host() and not tool_env:
            result.append(
                f"netlab {version.strip()} is older than the {versions.MIN_NETLAB_VERSION} this UI wants. The "
                "container runs the netlab on your host's login PATH, not the PATH and PYTHONPATH of your terminal. "
                "To use another install, pick its netlab executable below, or set NETLAB_UI_TOOL_ENV "
                '(for example {"PYTHONPATH": "/path/to/netlab"}).'
            )
    if not info["found"]:
        where = "on the host" if location.on_host() else "on this machine"
        result.append(
            f"No netlab was found {where}. Press “Install netlab for me” below (a private copy, nothing "
            "system-wide), or pick the executable of one you already have."
        )
    return result


def _environment() -> dict:
    info = location.environment_info()
    version = versions.cached_version() if info["found"] else None
    netsim = location.probe_netsim() if info["found"] else None
    tool_env = config.tool_env()
    info.update(
        {
            "netsimDir": (netsim or {}).get("packageDir"),
            "netsimVersion": (netsim or {}).get("version") or None,
            "toolEnv": tool_env,
            "warnings": _warnings(info, version, netsim, tool_env),
            "netlabVersion": version,
            "netlabVersionSupported": versions.version_at_least(version) if version else None,
            "minNetlabVersion": versions.MIN_NETLAB_VERSION,
            "containerlab": runner.is_containerlab_installed(),
            "libvirt": runner.is_libvirt_installed(),
        }
    )
    return info


def _run_on_host(script: str, value: str) -> subprocess.CompletedProcess[str] | None:
    """Run the fixed ``script`` on the host as the user, with ``value`` (what the user typed) on stdin.

    The value never becomes part of a command line: the script reads it with ``read -r`` and only ever
    uses it quoted, so it is data, not code."""
    argv, env = host.command(["sh", "-c", script], {})
    try:
        return subprocess.run(argv, input=value + "\n", capture_output=True, text=True, timeout=15, env=env)
    except (OSError, subprocess.SubprocessError):
        return None


def _resolve_on_host(path: str) -> str | None:
    """:func:`_resolve_candidate` for a netlab on the host (``location.on_host``)."""
    script = 'IFS= read -r c && p=$(command -v -- "$c") && [ -x "$p" ] && readlink -f -- "$p"'
    proc = _run_on_host(script, host.expand_user(path))
    lines = proc.stdout.strip().splitlines() if proc else []
    found = lines[-1] if proc and proc.returncode == 0 and lines else ""
    return found if found.startswith("/") and Path(found).name.lower() == "netlab" else None


def _resolve_candidate(path: str) -> str | None:
    """Absolute path to a netlab binary for a user-supplied value (bare name via
    PATH, or an explicit/relative/absolute path), or ``None`` if it isn't there."""
    if location.on_host():
        return _resolve_on_host(path)
    if os.path.sep in path or (os.altsep and os.altsep in path):
        candidate = Path(path).expanduser()
        # By design: this is a Settings-UI feature letting an
        # operator point the backend at any netlab install on the host, so there is no
        # workspace/root to contain it to. It's gated by is_file()/name/X_OK below and by
        # `_runs_as_netlab` actually invoking the binary before it's trusted.
        resolved = candidate.resolve() if candidate.is_file() else None
    else:
        found = shutil.which(path)
        resolved = Path(found).resolve() if found else None
    if resolved is None or resolved.name.lower() not in {"netlab", "netlab.exe"}:
        return None
    if not os.access(resolved, os.X_OK):
        return None
    return str(resolved)


def _runs_as_netlab(binary: str) -> bool:
    """True if the selected install's ``netlab version`` command succeeds."""
    binary_dir = str(Path(binary).parent)
    if location.on_host():
        # Like below: `netlab` by name, with the chosen directory first on PATH.
        proc = _run_on_host('IFS= read -r d && PATH="$d:$PATH" && export PATH && exec netlab version', binary_dir)
        return proc is not None and proc.returncode == 0
    child_path = os.pathsep.join([binary_dir, location.child_path()])
    try:
        proc = subprocess.run(
            ["netlab", "version"],
            capture_output=True,
            text=True,
            timeout=10,
            env={**os.environ, "PATH": child_path},
            shell=False,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return proc.returncode == 0


@router.get("/netlab", response_model=NetlabEnvironment)
async def get_netlab_environment() -> dict:
    return _environment()


@router.put("/netlab", response_model=NetlabEnvironment)
async def set_netlab_path(body: SetNetlabPathRequest) -> dict:
    raw = (body.path or "").strip()
    path = raw or None

    if path is not None:
        resolved = _resolve_candidate(path)
        if not resolved:
            raise HTTPException(status_code=400, detail=f"No netlab binary found at {path!r}.")
        if not _runs_as_netlab(resolved):
            raise HTTPException(
                status_code=400,
                detail=f"{path!r} was found but `netlab version` did not run successfully.",
            )

    location.set_configured_bin(resolved if path is not None else None)
    # The install may have changed — drop the process-lifetime version cache so
    # the response (and later health polls) reflect the newly configured netlab.
    versions.reset_version_cache()
    return _environment()


class ManagedNetlab(BaseModel):
    directory: str
    installed: bool
    netlabPath: str
    active: bool
    canInstall: bool
    python: str | None = None
    packages: list[str]
    where: str


@router.get("/netlab/managed", response_model=ManagedNetlab)
def get_managed_netlab() -> dict:
    """The netlab that netlab-ui can install for you in its own virtual environment."""
    return managed.status()


@router.post("/netlab/install/stream", response_model=None)
async def install_managed_netlab():
    """Create or update the managed netlab (venv + ``pip install networklab ansible``) and stream the output
    (``{stream, line}`` then ``{done, code}``). On success the UI uses it. Closing the stream stops pip."""

    async def gen():
        async for stream, line in managed.install():
            if stream == "exit":
                yield f"data: {json.dumps({'done': True, 'code': int(line)})}\n\n"
            else:
                yield f"data: {json.dumps({'stream': stream, 'line': line})}\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream", headers=SSE_HEADERS)


@router.get("/container", response_model=ContainerDiagnostics)
def get_container_diagnostics(refresh: bool = False) -> dict:
    # Plain `def`: the self-inspection shells out to `docker inspect`, so it
    # runs in FastAPI's threadpool instead of blocking the event loop.
    return container_env.diagnose(refresh=refresh)


@router.get("/host", response_model=HostDiagnostics)
def get_host_diagnostics(refresh: bool = False) -> dict:
    return host_env.diagnose(refresh=refresh)


class SetupItem(BaseModel):
    id: str
    description: str = ""


class SetupCatalog(BaseModel):
    install: list[SetupItem]
    builds: list[SetupItem]
    boxes: list[str]
    tests: list[str]


class SetupRun(BaseModel):
    action: setup.SetupAction
    target: str


class BoxRecipe(BaseModel):
    device: str
    text: str


@router.get("/setup", response_model=SetupCatalog)
async def get_setup_catalog() -> dict:
    """What netlab's setup commands offer: install scripts, buildable
    routing daemons, Vagrant box recipes and self-tests."""
    return await setup.catalog()


@router.post("/setup/stream", response_model=None)
async def run_setup(body: SetupRun):
    """Run ``netlab test|install|clab build`` and stream its output. Frames:
    ``{stream, line}`` then ``{done, code}`` (or ``{error}``), like the
    lifecycle streams. Closing the stream stops the command."""
    try:
        setup.command(body.action, body.target, await setup.catalog())
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc

    async def gen():
        fmt = LineFilter()
        try:
            async for stream, line in setup.stream(body.action, body.target):
                if stream == "exit":
                    for out_stream, out_line in fmt.flush():
                        yield f"data: {json.dumps({'stream': out_stream, 'line': out_line})}\n\n"
                    yield f"data: {json.dumps({'done': True, 'code': int(line)})}\n\n"
                else:
                    for out_stream, out_line in fmt.feed(stream, line):
                        yield f"data: {json.dumps({'stream': out_stream, 'line': out_line})}\n\n"
        except runner.NetlabNotInstalled:
            message = "netlab is not installed or could not be started. Check Settings → Environment."
            yield f"data: {json.dumps({'error': message})}\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream", headers=SSE_HEADERS)


@router.get("/setup/box-recipe", response_model=BoxRecipe)
async def get_box_recipe(device: str) -> dict:
    """How to build a Vagrant box for ``device`` (``netlab libvirt config``)."""
    try:
        return {"device": device, "text": await setup.box_recipe(device)}
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
