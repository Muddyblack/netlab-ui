"""FastAPI application entrypoint for the netlab APP backend (the netlab adapter
/ BFF). Routers are kept thin; all real logic lives in ``services/``."""

from __future__ import annotations

import asyncio
import contextlib
import importlib.metadata
import logging
import os
import subprocess
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from netlab_ui.app.auth import BasicAuthMiddleware, configured_token, configured_users
from netlab_ui.app.contract.responses import HealthStatus
from netlab_ui.app.contract.router import router as contract_router
from netlab_ui.app.docs.router import router as docs_router
from netlab_ui.app.environment.router import router as environment_router
from netlab_ui.app.lab.router import fs_router, runtime_files_router
from netlab_ui.app.lab.router import router as lab_router
from netlab_ui.app.lenses.router import router as lenses_router
from netlab_ui.app.plugins.router import router as plugins_router
from netlab_ui.app.schema.router import router as schema_router
from netlab_ui.app.shell.spec import router as terminal_spec_router
from netlab_ui.app.shell.ws import router as shell_router
from netlab_ui.app.user_state import router as user_state_router
from netlab_ui.services import assistant, events, host, lab_limits, monitoring, updates
from netlab_ui.services.netlab import runner, versions

logger = logging.getLogger(__name__)


def _app_version() -> str:
    """Return the app release identifier.

    Release builds should set NETLAB_UI_VERSION from the release tag. Local
    builds fall back to git describe so the About dialog shows the actual source
    revision without another committed version file.
    """
    if version := os.environ.get("NETLAB_UI_VERSION"):
        return version
    repo = Path(__file__).resolve().parents[3]
    if not (repo / ".git").exists():
        # Installed from a wheel/package: setuptools-scm stamped the version at build time.
        try:
            return importlib.metadata.version("netlab-ui")
        except importlib.metadata.PackageNotFoundError:
            return "dev"
    try:
        return (
            subprocess.run(
                ["git", "describe", "--tags", "--dirty", "--always"],
                capture_output=True,
                check=False,
                cwd=repo,
                text=True,
                timeout=2,
            ).stdout.strip()
            or "dev"
        )
    except (OSError, subprocess.SubprocessError):
        return "dev"


APP_VERSION = _app_version()


# Optional MCP server for AI agents (see services/assistant/). Absent dependencies
# or NETLAB_APP_ASSISTANT=off must leave the rest of the backend untouched, so the
# import is guarded exactly like watchfiles in services/events.py.
_assistant_router = None
_assistant_mcp = None
if assistant.assistant_enabled():
    try:
        from netlab_ui.app.assistant.router import router as _assistant_router
        from netlab_ui.services.assistant import mcp_server as _assistant_mcp
    except ImportError:  # pragma: no cover - depends on the install extra
        logging.getLogger(__name__).warning("MCP server enabled but its dependencies are missing", exc_info=True)
        _assistant_router = None
        _assistant_mcp = None


def _warm_tool_versions() -> None:
    versions.cached_version()
    versions.containerlab_version()
    versions.libvirt_version()


@asynccontextmanager
async def _lifespan(_app: FastAPI) -> AsyncIterator[None]:
    # Push file-change events to connected UIs (no-op if watchfiles is absent).
    watcher = asyncio.create_task(events.watch_workspaces())
    # Warm the tool-version cache so the first /api/health (the startup
    # splash) doesn't wait on `containerlab version`.
    warmup = asyncio.create_task(asyncio.to_thread(_warm_tool_versions))
    # The monitoring plugin link in ~/.netlab may point at another environment's path.
    with contextlib.suppress(OSError, RuntimeError):
        monitoring.repair_plugin_link()
    # Shut down labs whose lease ran out (only when NETLAB_UI_LAB_HOURS is set).
    reaper = asyncio.create_task(lab_limits.reap_forever())
    try:
        if _assistant_mcp is not None:
            # A mounted sub-app's lifespan is not run by Starlette, so the MCP
            # session manager has to be entered here.
            async with _assistant_mcp.session_manager():
                yield
        else:
            yield
    finally:
        watcher.cancel()
        warmup.cancel()
        reaper.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await watcher


# No custom default_response_class: this FastAPI version serializes routes
# with a response_model straight to JSON bytes via Pydantic, which is already
# faster than orjson-wrapping (ORJSONResponse is deprecated upstream).
# One schema per model (no "-Input"/"-Output" pairs): FastAPI versions disagree on when to split them, so
# frontend/src/api/generated.ts would change with whichever FastAPI ran `npm run gen:api`.
app = FastAPI(title="netlab APP backend", version=APP_VERSION, lifespan=_lifespan, separate_input_output_schemas=False)

# The frontend is served from a separate Vite dev server in development.
# This backend can deploy labs and open shells into nodes, so it must not be
# drivable from arbitrary web origins (drive-by localhost requests / DNS
# rebinding): allow only local dev origins by default, overridable via a
# comma-separated NETLAB_UI_CORS_ORIGINS for remote/multi-host setups.
_cors_origins = [o.strip() for o in os.environ.get("NETLAB_UI_CORS_ORIGINS", "").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_origin_regex=None
    if _cors_origins
    # VS Code webviews have a vscode-webview:// origin; they can only get in with the API token.
    else r"(https?://(localhost|127\.0\.0\.1)(:\d+)?|vscode-webview://[a-z0-9-]+)"
    if configured_token()
    else r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_methods=["*"],
    allow_headers=["*"],
)

# Optional login (NETLAB_UI_AUTH=user:password) — see app/auth.py. Added after
# CORS so it wraps it: every request, SSE stream and WebSocket is checked.
_users = configured_users()
_token = configured_token()
if _users or _token:
    app.add_middleware(BasicAuthMiddleware, users=_users, token=_token, public=lambda path: _is_frontend_file(path))


# Filesystem errors (e.g. a sidecar file owned by another user) must become a
# real JSON response: handlers registered here run inside the middleware stack,
# so CORS headers are attached — an unhandled exception bypasses CORSMiddleware
# and the browser reports an opaque CORS failure instead of the actual cause.
@app.exception_handler(OSError)
async def _os_error_handler(_request: Request, exc: OSError) -> JSONResponse:
    logger.exception("Unhandled filesystem error", exc_info=exc)
    return JSONResponse(status_code=500, content={"detail": "A filesystem operation failed."})


app.include_router(contract_router)
app.include_router(lab_router)
app.include_router(lenses_router)
app.include_router(runtime_files_router)
app.include_router(fs_router)
app.include_router(shell_router)
app.include_router(terminal_spec_router)
app.include_router(plugins_router)
app.include_router(schema_router)
app.include_router(docs_router)
app.include_router(environment_router)
app.include_router(user_state_router)

if _assistant_router is not None and _assistant_mcp is not None:
    app.include_router(_assistant_router)
    # Agent CLIs (and any MCP client the user points at this lab) attach here.
    _assistant_mcp.install(app)


# Plain `def`: probing tool versions shells out (first call, or after an
# upgrade), which must not stall the event loop for every other request.
@app.get("/api/health", response_model=HealthStatus)
def health():
    netlab_version = versions.cached_version()
    containerlab_present = runner.is_containerlab_installed()
    libvirt_present = runner.is_libvirt_installed()
    return {
        "ok": True,
        "appVersion": APP_VERSION,
        "netlab": runner.is_installed(),
        "containerlab": containerlab_present,
        "libvirt": libvirt_present,
        "netlabVersion": netlab_version,
        "containerlabVersion": versions.containerlab_version() if containerlab_present else None,
        "containerlabWantedVersion": versions.containerlab_wanted_version(),
        "libvirtVersion": versions.libvirt_version() if libvirt_present else None,
        "netlabVersionSupported": versions.version_at_least(netlab_version) if netlab_version else None,
        "minNetlabVersion": versions.MIN_NETLAB_VERSION,
        "netlabComponents": versions.cached_version_components(),
    }


class UpdateStatus(BaseModel):
    current: str
    latest: str | None = None
    available: bool
    releaseUrl: str
    upgradeCommand: str | None = None


# Plain `def`: the lookup is a blocking HTTP call (cached for hours, so it is rare).
@app.get("/api/update", response_model=UpdateStatus)
def update_status():
    """Is a newer netlab-ui release on PyPI? The UI shows a notice the user can dismiss per version."""
    if host.in_container():
        from netlab_ui.services import container_env

        command = container_env.upgrade_command()
    else:
        from netlab_ui import cli

        command = cli.upgrade_command()
    return updates.status(APP_VERSION, command)


# In dev, the frontend runs on its own Vite server (:5173) and CORS above
# covers it. In the single-container deployment, `npm run build` output is
# baked into the image and this backend serves it directly on the same port
# as the API — no separate frontend process, no CORS needed. Mounted last so
# it never shadows an /api/* route: Starlette matches routes in registration
# order, and this StaticFiles mount only catches what nothing above matched.
class _FrontendFiles(StaticFiles):
    """The built UI: Vite's content-hashed /assets/* never change, so browsers
    may keep them forever; index.html must be revalidated to pick up a new
    build. Without these headers every reload re-requested ~100 files."""

    async def get_response(self, path: str, scope):  # type: ignore[no-untyped-def]
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            immutable = path.startswith("assets/")
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if immutable else "no-cache"
        return response


def _find_frontend_dist() -> Path:
    """The built UI: $FRONTEND_DIST_DIR, then the copy bundled in the wheel, then the distro package's directory."""
    configured = os.environ.get("FRONTEND_DIST_DIR")
    candidates = [
        Path(configured) if configured else None,
        Path(__file__).resolve().parents[1] / "_frontend",
        Path("/usr/share/netlab-ui/frontend"),
        Path("/app/frontend_dist"),
    ]
    for candidate in candidates:
        if candidate and (candidate / "index.html").is_file():
            return candidate
    return Path(configured or "/app/frontend_dist")


_frontend_dist = _find_frontend_dist()


def _is_frontend_file(path: str) -> bool:
    """Is ``path`` the UI page or one of its files? Those carry no secrets and must load before the token is known."""
    if path in {"", "/", "/index.html"}:
        return True
    root = _frontend_dist.resolve()
    target = (root / path.lstrip("/")).resolve()
    return target.is_relative_to(root) and target.is_file()


if _frontend_dist.is_dir():
    # Compressed: the bundle is ~4.7 MB raw, ~1.3 MB gzipped. Only the static
    # mount is wrapped, so API event streams are never buffered by gzip.
    app.mount(
        "/",
        GZipMiddleware(_FrontendFiles(directory=_frontend_dist, html=True), minimum_size=1024),
        name="frontend",
    )
