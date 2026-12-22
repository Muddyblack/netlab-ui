"""HTTP surface for AI agents: MCP connection details, agent terminals and
change proposals.

netlab-ui has no chat of its own. Users point their own agent (Claude Code,
Codex, Copilot, Cursor, Kiro, …) at the MCP server, or have netlab-ui start the
agent's own CLI in a terminal tab; this router tells the UI how to connect one
and lets the user apply or reject what an agent proposed. The one piece of real
logic here is applying an approved proposal, because that is where an agent
crosses from reading into writing and has to go through the session's topology
host to stay undoable.
"""

from __future__ import annotations

import asyncio
import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request, WebSocket
from pydantic import BaseModel

from netlab_ui.app import auth
from netlab_ui.app.assistant.responses import (
    AssistantAck,
    AssistantApplyRequest,
    AssistantCapabilities,
    AssistantProposalList,
    AssistantProposalResult,
)
from netlab_ui.app.sessions.store import store
from netlab_ui.services import host
from netlab_ui.services.assistant import guide, harness, mcp_server, notes, proposals, sketch, tools
from netlab_ui.services.assistant.config import mcp_base_url, mcp_token
from netlab_ui.services.events import hub
from netlab_ui.services.netlab import containers, runner

router = APIRouter(prefix="/api/assistant", tags=["assistant"])


@router.get("/capabilities", response_model=AssistantCapabilities)
def capabilities(request: Request):
    """What the AI agents panel needs to show how to connect an agent."""
    base = str(request.base_url)  # the address the UI reached us on, whatever the port
    return {
        "enabled": True,
        "mcp": {
            "url": mcp_base_url(base),
            "authHeader": f"Bearer {mcp_token()}",
            "tools": mcp_server.tool_names(),
            "clientConfig": mcp_server.describe_config(base),
        },
        "harnesses": harness.available(base),
        "harnessesAllowed": _harness_allowed(request.client.host if request.client else None),
        "agentsRunOn": host.mode(),
        "agentsNote": host.note(),
    }


def _harness_allowed(client_host: str | None) -> bool:
    """Agent terminals run the user's agent, logged in as them, on the backend host."""
    return auth.local_process_allowed(client_host)


@router.websocket("/harness/{harness_id}/terminal")
async def harness_terminal(websocket: WebSocket, harness_id: str, sessionId: str, mcp: bool = True, yolo: bool = False):
    """The user's own agent CLI in a PTY, started in the lab's directory and
    connected to the MCP server (unless ``mcp=false``). The UI is the CLI's own
    terminal interface."""
    from netlab_ui.app.shell.ws import bridge_pty

    await websocket.accept()
    selected = harness.get(harness_id)
    if selected is None:
        await websocket.send_text(f"\r\n[unknown agent {harness_id!r}]\r\n")
        await websocket.close()
        return
    if not _harness_allowed(websocket.client.host if websocket.client else None):
        await websocket.send_text(
            "\r\n[agent terminals are only available from the netlab-ui host itself unless a login is "
            "configured (NETLAB_UI_AUTH)]\r\n"
        )
        await websocket.close()
        return
    session = store.get(sessionId)
    if session is None:
        await websocket.send_text("\r\n[unknown session — reopen the lab]\r\n")
        await websocket.close()
        return
    try:
        # The agent runs on this host: point it at the address the UI used (ws → http).
        base = str(websocket.base_url.replace(scheme="https" if websocket.url.scheme == "wss" else "http"))
        lab_dir = Path(session.topology_path).parent
        argv, env, notes = await prepare_agent(selected, base, lab_dir, mcp, yolo)
    except FileNotFoundError as exc:
        await websocket.send_text(f"\r\n[{exc}]\r\n")
        await websocket.close()
        return
    for note in notes:
        await websocket.send_text(f"\r\n[{note}]\r\n")
    shell = await asyncio.to_thread(host.login_shell)
    argv, env = host.wrap(harness.then_shell(argv, shell), env, lab_dir)
    await bridge_pty(websocket, argv, lab_dir, env)


async def prepare_agent(
    selected: harness.Harness, base: str, lab_dir: Path, mcp: bool, yolo: bool
) -> tuple[list[str], dict[str, str], list[str]]:
    """Everything before an agent can start: ``(argv, extra environment, notes for the user)``.
    Raises ``FileNotFoundError`` when its CLI isn't installed."""
    # These look for the CLI (on the host, when running in a container): off the event loop.
    argv, env = await asyncio.to_thread(harness.launch_spec, selected, base, lab_dir, mcp, yolo)
    setup = await asyncio.to_thread(harness.setup_commands, selected, base, mcp)
    notes: list[str] = []
    if not mcp:
        notes.append("netlab-ui: started without a lab connection (the MCP switch is off)")
    elif selected.mcp == "manual":
        notes.append(
            f"netlab-ui: {selected.name} cannot be connected automatically; "
            "see 'Connect a tool by hand' in the AI agents tab"
        )
    for command, command_env in setup:
        spawn, spawn_env = host.wrap(command, command_env, lab_dir)
        if note := await _run_setup(spawn, spawn_env, lab_dir, command):
            notes.append(note)
    if yolo and selected.id not in harness.YOLO_FLAGS:
        notes.append(f"netlab-ui: {selected.name} has no known skip-permissions flag; started normally")
    return argv, env, notes


async def _run_setup(argv: list[str], env: dict[str, str], cwd: Path, command: list[str] | None = None) -> str | None:
    """Run one pre-launch command (registering the MCP server in an agent's own config).
    Returns a one-line note when it failed; the agent still starts, so one bad step
    never blocks the terminal. ``argv`` is what is spawned (possibly wrapped to run on the host);
    ``command`` is the command itself, for the messages."""
    command = command or argv
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv,
            cwd=str(cwd),
            env={**os.environ, **env},
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        out, _ = await asyncio.wait_for(proc.communicate(), timeout=30)
    except (OSError, TimeoutError):
        return f"could not run `{Path(command[0]).name} {command[1]}`"
    if proc.returncode:
        # "mcp remove" of a server that isn't there yet is expected to fail: say nothing.
        if "remove" in command[:3]:
            return None
        detail = out.decode(errors="replace").strip().splitlines()
        return f"`{Path(command[0]).name} mcp` failed: {detail[-1][:160] if detail else proc.returncode}"
    return None


class Selection(BaseModel):
    sessionId: str
    nodes: list[str] = []


@router.post("/selection", response_model=AssistantAck)
def set_selection(body: Selection):
    """Tell agents what the user has selected on the canvas."""
    tools.set_selection(body.sessionId, body.nodes)
    return {"ok": True}


class UiAction(BaseModel):
    id: str
    label: str
    detail: str = ""


class UiActions(BaseModel):
    sessionId: str
    actions: list[UiAction] = []


@router.post("/ui-actions", response_model=AssistantAck)
def set_ui_actions(body: UiActions):
    """What the user's UI can open for this lab, so agents can show them around."""
    guide.set_ui_actions(body.sessionId, [action.model_dump() for action in body.actions])
    return {"ok": True}


# ----------------------------------------------------------------- proposals
@router.get("/proposals", response_model=AssistantProposalList)
def list_proposals(session_id: str = Query(alias="sessionId")):
    return {"proposals": [p.as_dict() for p in proposals.store.for_session(session_id)]}


@router.post("/proposals/{proposal_id}/apply", response_model=AssistantProposalResult)
async def apply_proposal(proposal_id: str, body: AssistantApplyRequest | None = None):
    """Apply an approved proposal — an agent's only path to a topology write."""
    proposal = _require_proposal(proposal_id)
    if proposal.status != "pending":
        raise HTTPException(409, f"proposal is already {proposal.status}")

    session = store.get(proposal.session_id)
    if session is None:
        raise HTTPException(404, "unknown session")

    # The diff the user approved was computed against base_revision. If the
    # topology moved since, applying it could mean something different than
    # what they saw.
    if session.revision != proposal.base_revision:
        proposal.status = "stale"
        tools.notify_proposals(proposal.session_id)
        raise HTTPException(409, "the topology changed since this was proposed; ask the agent for an updated proposal")

    if proposal.kind == "action":
        await _run_action(proposal)
        proposal.status = "applied"
        tools.notify_proposals(proposal.session_id)
        return {"ok": True, "proposal": proposal.as_dict(), "revision": session.revision}

    # New nodes land where the user saw their ghosts, not at the canvas default. Part of the same batch,
    # so undo reverses the placement with the proposal.
    commands = list(proposal.commands)
    added = {node["name"] for node in (proposal.changes or {}).get("nodesAdded", [])}
    placed = [
        {"id": name, "position": {"x": point.x, "y": point.y}}
        for name, point in (body.positions if body else {}).items()
        if name in added
    ]
    if placed:
        commands.append({"type": "savePositions", "payload": {"positions": placed}})

    # Multiple commands go in as one batch so undo reverses the whole proposal.
    command: dict[str, Any] = commands[0] if len(commands) == 1 else {"type": "batch", "commands": commands}
    result = session.host.apply_command(command)
    if not result.ok:
        return {
            "ok": False,
            "proposal": proposal.as_dict(),
            "revision": session.revision,
            "error": result.error or "command failed",
        }

    proposal.status = "applied"
    tools.notify_proposals(proposal.session_id)
    hub.publish({"type": "files"})
    return {"ok": True, "proposal": proposal.as_dict(), "revision": result.revision}


@router.post("/proposals/{proposal_id}/reject", response_model=AssistantProposalResult)
def reject_proposal(proposal_id: str):
    proposal = _require_proposal(proposal_id)
    if proposal.status == "pending":
        proposal.status = "rejected"
        tools.notify_proposals(proposal.session_id)
    return {"ok": True, "proposal": proposal.as_dict()}


def _require_proposal(proposal_id: str) -> proposals.Proposal:
    proposal = proposals.store.get(proposal_id)
    if proposal is None:
        raise HTTPException(404, "unknown proposal")
    return proposal


async def _run_action(proposal: proposals.Proposal) -> None:
    """Execute a non-edit proposal (currently: netem link impairment)."""
    action = proposal.action or {}
    if action.get("type") == "faultTest":
        await _run_fault_test(proposal, action)
        return
    if action.get("type") != "netem":
        raise HTTPException(400, f"unsupported action {action.get('type')!r}")

    session = store.get(proposal.session_id)
    node = str(action.get("node") or "")
    status = await runner.status_for(session.topology_path) if session else {}
    nodes = status.get("nodes", {}) if isinstance(status, dict) else {}
    info = (nodes.get(node) or {}) if isinstance(nodes, dict) else {}
    # netlab's status names the container `provider_name`.
    container = info.get("provider_name") or info.get("container")
    if not container:
        raise HTTPException(409, f"node {node!r} is not running under containerlab")

    result = await containers.netem_set(
        container,
        str(action.get("interface") or ""),
        delay=str(action.get("delay") or ""),
        jitter=str(action.get("jitter") or ""),
        loss=str(action.get("loss") or ""),
    )
    if result.code != 0:
        raise HTTPException(500, result.stderr or "netem failed")


async def _run_fault_test(proposal: proposals.Proposal, action: dict[str, Any]) -> None:
    """Start the fault test the user approved (it runs in the background)."""
    from netlab_ui.app.contract import commands
    from netlab_ui.services import monitoring_scenarios

    session = store.get(proposal.session_id)
    if session is None:
        raise HTTPException(404, "unknown session")
    lab_dir = Path(session.topology_path).parent
    try:
        if action.get("name"):
            attrs = commands.load_topology(session.topology_path).attrs
            monitoring_scenarios.start_named(lab_dir, attrs, str(action["name"]))
        else:
            monitoring_scenarios.start(
                lab_dir,
                list(action.get("links") or []),
                int(action.get("cycles") or 3),
                float(action.get("downSeconds") or 10),
                float(action.get("upSeconds") or 30),
                120,
                validate_after=action.get("validateAfter"),
                validate_during=action.get("validateDuring"),
                expect_recovery=action.get("expectRecovery"),
            )
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(409, str(exc)) from exc


# --------------------------------------------------------------------- notes
def _notes_dir(session_id: str) -> Path:
    session = store.get(session_id)
    if session is None:
        raise HTTPException(404, "unknown session")
    return Path(session.topology_path).parent


@router.get("/notes")
def list_notes(session_id: str = Query(alias="sessionId")) -> dict[str, Any]:
    """What agents saved about this lab, for the AI agents panel."""
    try:
        return {"notes": notes.load(_notes_dir(session_id))}
    except tools.ToolError as exc:
        raise HTTPException(500, str(exc)) from exc


@router.delete("/notes/{note_id}", response_model=AssistantAck)
def delete_note(note_id: str, session_id: str = Query(alias="sessionId")):
    try:
        if not notes.delete(_notes_dir(session_id), note_id):
            raise HTTPException(404, "no such note")
    except tools.ToolError as exc:
        raise HTTPException(500, str(exc)) from exc
    return {"ok": True}


# -------------------------------------------------------------------- sketch
class SketchUpload(BaseModel):
    sessionId: str
    imageBase64: str
    strokes: list[Any] = []
    nodes: list[dict[str, Any]] = []


class SketchSaved(BaseModel):
    path: str


@router.post("/sketch", response_model=SketchSaved)
async def save_sketch(body: SketchUpload):
    """Store the user's drawing in the lab's folder for ``get_sketch``."""
    import base64
    import binascii

    try:
        image = base64.b64decode(body.imageBase64, validate=True)
        path = await asyncio.to_thread(
            sketch.save, _notes_dir(body.sessionId), image, {"strokes": body.strokes, "nodes": body.nodes}
        )
    except (binascii.Error, ValueError, tools.ToolError) as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"path": str(path)}


class SketchStrokes(BaseModel):
    strokes: list[Any] = []


class SketchStrokesUpload(SketchStrokes):
    sessionId: str


@router.get("/sketch/strokes", response_model=SketchStrokes)
async def get_sketch_strokes(session_id: str = Query(alias="sessionId")):
    """The pen strokes saved for this lab, so a reload brings the drawing back."""
    data = await asyncio.to_thread(sketch.load, _notes_dir(session_id))
    return {"strokes": (data or {}).get("strokes", [])}


@router.put("/sketch/strokes", response_model=AssistantAck)
async def put_sketch_strokes(body: SketchStrokesUpload):
    """Autosave the pen strokes (no picture; Generate renders that)."""
    try:
        await asyncio.to_thread(sketch.save_strokes, _notes_dir(body.sessionId), body.strokes)
    except tools.ToolError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"ok": True}
