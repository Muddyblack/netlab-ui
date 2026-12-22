"""Versions of netlab and the tools around it, probed once and cached."""

from __future__ import annotations

import contextlib
import os
import re
import shutil
import signal
import subprocess
import tempfile

from netlab_ui.services import host
from netlab_ui.services.netlab import location, runner


def _tool_output(binary: str, args: list[str], timeout: float = 3) -> tuple[str, str] | None:
    """Run a small tool probe without subprocess pipes.

    Some CLIs spawn helpers that inherit stdout/stderr. ``subprocess.run`` then
    waits forever for those inherited pipe handles after a timeout, especially
    when FastAPI invokes a sync route in its worker thread. Temporary files and
    a dedicated process group make the timeout deterministic.
    """
    # "netlab" honors the configured location (env/Settings UI), not just PATH,
    # so version probes report the same install the CLI actually runs.
    resolved = location.netlab_command() if binary == "netlab" else shutil.which(binary)
    if binary == "containerlab":
        resolved = runner.containerlab_path()
    if not resolved or not (os.path.isabs(resolved) or shutil.which(resolved)):
        return None
    argv, env = (
        location.spawn_args([resolved, *args], runner._child_env())
        if binary in {"netlab", "containerlab"}
        else ([resolved, *args], runner._child_env())
    )
    if argv[0] != resolved:
        timeout += 5  # run on the host: nsenter and a login shell come first
    with tempfile.TemporaryFile(mode="w+") as stdout_file, tempfile.TemporaryFile(mode="w+") as stderr_file:
        process: subprocess.Popen[str] | None = None
        try:
            process = subprocess.Popen(
                argv,
                stdout=stdout_file,
                stderr=stderr_file,
                env=env,
                text=True,
                start_new_session=True,
            )
            process.wait(timeout=timeout)
        except (OSError, subprocess.SubprocessError):
            if process is not None and process.poll() is None:
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except OSError:
                    with contextlib.suppress(OSError):
                        process.kill()
                with contextlib.suppress(subprocess.SubprocessError):
                    process.wait(timeout=1)
            return None
        stdout_file.seek(0)
        stderr_file.seek(0)
        return stdout_file.read(), stderr_file.read()


_tool_version_cache: dict[tuple[str, tuple[str, ...]], tuple[float, str | None]] = {}


def tool_version(binary: str, args: list[str]) -> str | None:
    """Return the first non-empty stdout/stderr line from a local tool version
    command, or None if the tool is unavailable or cannot be queried.

    Cached per resolved binary and its mtime: ``containerlab version`` alone
    takes about a second, and /api/health asks on every call."""
    resolved = runner.containerlab_path() if binary == "containerlab" else shutil.which(binary)
    if resolved is None:
        return None
    try:
        on_host = binary == "containerlab" and location.on_host()
        mtime = os.stat(host.host_file(resolved) if on_host else resolved).st_mtime
    except OSError:
        mtime = 0.0
    key = (resolved, tuple(args))
    cached = _tool_version_cache.get(key)
    if cached and cached[0] == mtime:
        return cached[1]
    version = _tool_version_uncached(binary, args)
    _tool_version_cache[key] = (mtime, version)
    return version


def _tool_version_uncached(binary: str, args: list[str]) -> str | None:
    result = _tool_output(binary, args)
    if result is None:
        return None
    stdout, stderr = result
    output = stdout or stderr
    return next((line.strip() for line in output.splitlines() if line.strip()), None)


def parse_version_components(output: str) -> list[dict[str, str | bool]]:
    """Parse dependency sections printed by ``netlab version``."""
    section_categories = {
        "Required packages:": "required",
        "Optional packages:": "optional",
        "Ansible components:": "ansible",
    }
    category: str | None = None
    components: list[dict[str, str | bool]] = []
    for raw_line in output.splitlines():
        line = raw_line.strip()
        if line in section_categories:
            category = section_categories[line]
            continue
        if not line:
            category = None
            continue
        if category is None or ":" not in line:
            continue
        name, raw_version = (part.strip() for part in line.split(":", 1))
        installed = raw_version.lower() not in {"not installed", "missing", "none"}
        components.append(
            {
                "name": name,
                "version": raw_version if installed else None,
                "category": category,
                "installed": installed,
            }
        )
    return components


_components_cache: list[dict[str, str | bool]] | None = None


def cached_version_components() -> list[dict[str, str | bool]]:
    """Return structured ``netlab version`` dependency information."""
    global _components_cache
    if _components_cache is not None:
        return _components_cache
    _load_netlab_version()
    return _components_cache or []


def containerlab_version() -> str | None:
    return tool_version("containerlab", ["version", "--short"])


def containerlab_wanted_version() -> str | None:
    """The containerlab release the installed netlab asks for (``version:`` in
    its ``providers/clab.yml``), so the UI never carries its own copy."""
    package = location.netsim_package_dir()
    if package is None:
        return None
    try:
        text = (package / "providers" / "clab.yml").read_text(encoding="utf-8")
    except OSError:
        return None
    match = re.search(r'^version:\s*["\']?(\d+(?:\.\d+)+)', text, re.MULTILINE)
    return match.group(1) if match else None


def libvirt_version() -> str | None:
    return tool_version("virsh", ["--version"])


# Bump this when the backend starts depending on a netlab CLI/library feature
# that only exists in a newer release, so users on an older netlab get a clear
# "upgrade netlab" message instead of a cryptic mid-command failure.
MIN_NETLAB_VERSION = "26.10"

_VERSION_RE = re.compile(r"(\d+)\.(\d+)(?:\.(\d+))?")


def parse_version(text: str) -> tuple[int, ...] | None:
    match = _VERSION_RE.search(text)
    if not match:
        return None
    return tuple(int(part) for part in match.groups() if part is not None)


def version_at_least(installed: str, minimum: str = MIN_NETLAB_VERSION) -> bool | None:
    """Return whether ``installed`` (raw ``netlab version`` output or a bare
    version string) meets ``minimum``, or None if it could not be parsed."""
    installed_tuple = parse_version(installed)
    minimum_tuple = parse_version(minimum)
    if installed_tuple is None or minimum_tuple is None:
        return None
    return installed_tuple >= minimum_tuple


_version_cache: str | bool | None = False  # False = not yet checked, None = checked and unknown


def cached_version() -> str | None:
    """The first line of ``netlab version`` output, cached for the process
    lifetime — health checks poll frequently and the version cannot change
    without restarting this backend."""
    global _version_cache
    if _version_cache is not False:
        return _version_cache
    if not runner.is_installed():
        _version_cache = None
        return None
    _load_netlab_version()
    return _version_cache if _version_cache is not False else None


def _load_netlab_version() -> None:
    """One `netlab version` run (~0.5 s) fills both the version line and the
    component list; they used to run it once each."""
    global _version_cache, _components_cache
    result = _tool_output("netlab", ["version"], timeout=5)
    if result is None:
        _version_cache, _components_cache = None, []
        return
    output = result[0] or result[1]
    _version_cache = next((line.strip() for line in output.splitlines() if line.strip()), None)
    _components_cache = parse_version_components(output)


def reset_version_cache() -> None:
    """Invalidate cached version/components. Call after the netlab location
    changes (Settings UI) so subsequent probes re-run against the new install —
    the version *can* now change without a backend restart."""
    global _version_cache, _components_cache
    _version_cache = False
    _components_cache = None
