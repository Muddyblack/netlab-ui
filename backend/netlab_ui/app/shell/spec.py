"""What to run in a terminal the client owns, instead of a PTY bridged to a
WebSocket (``ws.py``): the VS Code extension runs these in VS Code's terminal."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from netlab_ui.app import auth
from netlab_ui.app.lab import common
from netlab_ui.services import host
from netlab_ui.services.netlab import runner

router = APIRouter(tags=["shell"])


class TerminalSpecRequest(BaseModel):
    sessionId: str
    kind: Literal["shell", "agent", "terminal"]
    # The node for a shell, the agent's id for an agent.
    target: str = ""
    # Agents: connected to the lab over MCP, and without permission prompts.
    mcp: bool = True
    yolo: bool = False


class TerminalSpec(BaseModel):
    name: str
    cwd: str
    # Empty: the user's default shell.
    argv: list[str] = []
    env: dict[str, str] = {}
    notes: list[str] = []


@router.post("/api/shell/spec", response_model=TerminalSpec)
async def terminal_spec(body: TerminalSpecRequest, request: Request):
    # The same rule as for the terminals this backend starts itself.
    if not auth.local_process_allowed(request.client.host if request.client else None):
        raise HTTPException(
            403, "Terminals are only available from the netlab-ui machine unless a login is configured."
        )
    lab_dir = Path(common.session_path(body.sessionId)).parent
    if body.kind == "terminal":
        return TerminalSpec(name=lab_dir.name, cwd=str(lab_dir))
    if body.kind == "agent":
        return await _agent(body, str(request.base_url), lab_dir)
    try:
        argv = runner.connect_argv(body.target)
    except runner.NetlabNotInstalled as exc:
        raise HTTPException(503, str(exc)) from exc
    # netlab finds the lab through $PWD.
    return TerminalSpec(name=body.target, cwd=str(lab_dir), argv=argv, env={"PWD": str(lab_dir)})


async def _agent(body: TerminalSpecRequest, base: str, lab_dir: Path) -> TerminalSpec:
    # The assistant is optional: only needed once an agent is asked for.
    from netlab_ui.app.assistant.router import prepare_agent
    from netlab_ui.services.assistant import harness

    selected = harness.get(body.target)
    if selected is None:
        raise HTTPException(404, f"Unknown agent {body.target!r}")
    try:
        argv, env, notes = await prepare_agent(selected, base, lab_dir, body.mcp, body.yolo)
    except FileNotFoundError as exc:
        raise HTTPException(409, str(exc)) from exc
    shell = await asyncio.to_thread(host.login_shell)
    argv, env = host.wrap(harness.then_shell(argv, shell), env, lab_dir)
    return TerminalSpec(name=selected.name, cwd=str(lab_dir), argv=argv, env=env, notes=notes)
