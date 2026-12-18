"""Host script button inspection and execution (clab-ui ``scriptButtonAnnotations``)."""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import os
import pwd
import signal
import time
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from netlab_ui.app.lab import common
from netlab_ui.services.netlab import location, runner

router = APIRouter()

MAX_INLINE_SCRIPT_BYTES = 128 * 1024
MAX_SCRIPT_TIMEOUT_SECONDS = 86_400
PREVIEW_BYTES = 64 * 1024
MAX_OUTPUT_BYTES = 512 * 1024


class HostScriptSourceRequest(BaseModel):
    sessionId: str
    scriptPath: str | None = None
    script: str | None = None


class HostScriptRunRequest(HostScriptSourceRequest):
    timeoutSeconds: float | None = Field(default=None, gt=0, le=MAX_SCRIPT_TIMEOUT_SECONDS)
    expectedSha256: str | None = None
    outputTitle: str | None = None


class HostScriptDescriptionResponse(BaseModel):
    kind: Literal["file", "inline"]
    resolvedPath: str | None = None
    sha256: str
    size: int
    owner: str | None = None
    foreign: bool
    content: str
    truncated: bool
    trustKey: str


class HostScriptResultResponse(BaseModel):
    exitCode: int | None
    stdout: str
    stderr: str
    timedOut: bool
    cancelled: bool = False
    durationMs: int


def _resolve_script(
    topology_path: str,
    script_path: str | None,
    script: str | None,
) -> tuple[Literal["file", "inline"], Path | None, bytes]:
    lab_dir = Path(topology_path).resolve().parent
    clean_path = (script_path or "").strip()
    if clean_path:
        raw_path = Path(clean_path)
        candidate = raw_path if raw_path.is_absolute() else (lab_dir / raw_path)
        # Keep the path confined to a configured workspace (or the lab's own
        # directory, e.g. for an adopted running lab outside workspaces).
        # Assign `resolved` directly inside the `startswith` guard or from
        # `resolve_workspace_path` so CodeQL's `py/path-injection` tracks it.
        resolved_str = os.path.normpath(os.path.realpath(str(candidate)))
        lab_dir_str = os.path.normpath(os.path.realpath(str(lab_dir)))
        if resolved_str == lab_dir_str:
            resolved = Path(lab_dir_str)
        elif resolved_str.startswith(lab_dir_str + os.sep):
            resolved = Path(resolved_str)
        else:
            resolved = common.resolve_workspace_path(resolved_str)
        if not resolved.is_file():
            raise HTTPException(404, f"Script file not found: {clean_path}")
        try:
            raw = resolved.read_bytes()
        except OSError as exc:
            raise HTTPException(400, f"Cannot read script file: {exc}") from exc
        return "file", resolved, raw

    body = script or ""
    if not body.strip():
        raise HTTPException(400, "Script has no path or body")
    raw = body.encode("utf-8")
    if len(raw) > MAX_INLINE_SCRIPT_BYTES:
        raise HTTPException(400, f"Inline script exceeds {MAX_INLINE_SCRIPT_BYTES} bytes")
    return "inline", None, raw


def _file_owner(path: Path) -> tuple[str | None, bool]:
    try:
        st = path.stat()
    except OSError:
        return None, False
    try:
        owner = pwd.getpwuid(st.st_uid).pw_name
    except KeyError:
        owner = str(st.st_uid)
    return owner, st.st_uid != os.getuid()


def _describe(
    topology_path: str, req: HostScriptSourceRequest
) -> tuple[HostScriptDescriptionResponse, Path | None, bytes]:
    kind, resolved, raw = _resolve_script(topology_path, req.scriptPath, req.script)
    sha256 = hashlib.sha256(raw).hexdigest()
    truncated = len(raw) > PREVIEW_BYTES
    preview = raw[:PREVIEW_BYTES].decode("utf-8", errors="replace")
    if kind == "file" and resolved is not None:
        owner, foreign = _file_owner(resolved)
        resolved_str = str(resolved)
    else:
        owner, foreign = None, False
        resolved_str = None
    trust_key = f"{topology_path}:{kind}:{resolved_str or 'inline'}:{sha256}"
    return (
        HostScriptDescriptionResponse(
            kind=kind,
            resolvedPath=resolved_str,
            sha256=sha256,
            size=len(raw),
            owner=owner,
            foreign=foreign,
            content=preview,
            truncated=truncated,
            trustKey=trust_key,
        ),
        resolved,
        raw,
    )


def _decode_output(data: bytes) -> str:
    if len(data) <= MAX_OUTPUT_BYTES:
        return data.decode("utf-8", errors="replace")
    kept = data[:MAX_OUTPUT_BYTES].decode("utf-8", errors="replace")
    return f"{kept}\n… (output truncated at {MAX_OUTPUT_BYTES} bytes)"


def _kill_process_group(proc: asyncio.subprocess.Process) -> None:
    if proc.returncode is not None:
        return
    with contextlib.suppress(ProcessLookupError, OSError):
        os.killpg(proc.pid, signal.SIGTERM)
    with contextlib.suppress(ProcessLookupError, OSError):
        proc.kill()


@router.post("/scripts/describe", response_model=HostScriptDescriptionResponse)
async def describe_host_script(body: HostScriptSourceRequest):
    topology_path = common.session_path(body.sessionId)
    desc, _, _ = _describe(topology_path, body)
    return desc


@router.post("/scripts/run", response_model=HostScriptResultResponse)
async def run_host_script(body: HostScriptRunRequest, request: Request):
    topology_path = common.session_path(body.sessionId)
    desc, resolved, raw = _describe(topology_path, body)
    if body.expectedSha256 and desc.sha256 != body.expectedSha256:
        raise HTTPException(409, "Script changed since confirmation; review and run again.")

    lab_dir = Path(topology_path).resolve().parent
    if desc.kind == "file" and resolved is not None:
        argv = ["bash", str(resolved)]
    else:
        argv = ["bash", "-c", raw.decode("utf-8")]

    spawn_argv, spawn_env = location.spawn_args(argv, env=runner._child_env(lab_dir), cwd=lab_dir)
    started = time.monotonic()
    proc = await asyncio.create_subprocess_exec(
        *spawn_argv,
        cwd=None if location.on_host() else str(lab_dir),
        env=spawn_env,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        start_new_session=True,
    )

    comm_task = asyncio.create_task(proc.communicate())
    timed_out = False
    cancelled = False
    deadline = (started + body.timeoutSeconds) if body.timeoutSeconds is not None else None

    try:
        while not comm_task.done():
            if await request.is_disconnected():
                cancelled = True
                _kill_process_group(proc)
                break
            if deadline is not None and time.monotonic() >= deadline:
                timed_out = True
                _kill_process_group(proc)
                break
            await asyncio.wait({comm_task}, timeout=0.15)
        stdout_bytes, stderr_bytes = await comm_task
    except asyncio.CancelledError:
        _kill_process_group(proc)
        raise

    duration_ms = max(0, int((time.monotonic() - started) * 1000))
    return HostScriptResultResponse(
        exitCode=proc.returncode,
        stdout=_decode_output(stdout_bytes),
        stderr=_decode_output(stderr_bytes),
        timedOut=timed_out,
        cancelled=cancelled,
        durationMs=duration_ms,
    )
