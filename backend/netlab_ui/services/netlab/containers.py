"""A running node's container: its state, interfaces and counters, and the
actions on it (start/stop, link impairments, interfaces up and down)."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

from netlab_ui.services.netlab import runner


def normalize_node_state(raw: str | None) -> str:
    """Map provider node status strings onto canonical clab-ui states.

    netlab passes docker's human status through verbatim ("Up 2 minutes",
    "Up 10 seconds (Paused)", "Exited (0) 3 minutes ago"), so anything that
    compares against the literal "running" never matches."""
    text = (raw or "").strip().lower()
    if not text:
        return "unknown"
    if "paused" in text:
        return "paused"
    if text.startswith("up") or "running" in text or "healthy" in text:
        return "running"
    if text.startswith(("exited", "created", "dead")) or "stopped" in text or "shut" in text:
        return "stopped"
    return "unknown"


async def netem_set(
    container_name: str,
    interface: str,
    *,
    delay: str = "",
    jitter: str = "",
    loss: str = "",
    rate: str = "",
    corruption: str = "",
) -> runner.CommandResult:
    """Apply (or clear, when all fields are empty) netem impairments on one
    container interface via `containerlab tools netem set`."""

    def _ms(value: str) -> str:
        text = value.strip()
        return f"{text}ms" if text.isdigit() else text

    args = ["tools", "netem", "set", "-n", container_name, "-i", interface]
    if delay.strip():
        args += ["--delay", _ms(delay)]
    if jitter.strip():
        args += ["--jitter", _ms(jitter)]
    if loss.strip():
        args += ["--loss", loss.strip()]
    if rate.strip():
        args += ["--rate", rate.strip()]
    if corruption.strip():
        args += ["--corruption", corruption.strip()]
    result = await runner._run_external("containerlab", args)
    if result.code and "unsupported kind: netem" in f"{result.stdout}{result.stderr}":
        # containerlab 0.79 applies the qdisc, then fails reading it back
        # ("extractXStats(): unsupported kind: netem"). Trust the kernel, not its exit code.
        _ifaces, qdiscs, _usage = await container_link_snapshot(container_name)
        applied = any(
            line.startswith("qdisc netem") and f" dev {interface} " in f"{line} " for line in qdiscs.splitlines()
        )
        if applied == any((delay.strip(), jitter.strip(), loss.strip(), rate.strip(), corruption.strip())):
            return runner.CommandResult(0, result.stdout, "")
    return result


# Whether the installed containerlab knows `apply` (added in 0.77) — probed
# once per process. `apply` reconciles a lab to its topology, re-creating the
# veth links a stopped/restarted container loses with older releases.
_clab_apply_supported: bool | None = None

NODE_ACTIONS = frozenset({"start", "stop", "restart", "pause", "unpause"})


async def _clab_supports_apply() -> bool:
    global _clab_apply_supported
    if _clab_apply_supported is None:
        probe = await runner._run_external("containerlab", ["apply", "--help"])
        _clab_apply_supported = probe.code == 0
    return _clab_apply_supported


_clab_node_lifecycle_supported: bool | None = None


async def _clab_supports_node_lifecycle() -> bool:
    """containerlab 0.77+ has `start`/`stop`/`restart --node`, which park a
    node's dataplane interfaces while it is down and restore them on start."""
    global _clab_node_lifecycle_supported
    if _clab_node_lifecycle_supported is None:
        probe = await runner._run_external("containerlab", ["stop", "--help"])
        _clab_node_lifecycle_supported = probe.code == 0 and "--node" in probe.stdout + probe.stderr
    return _clab_node_lifecycle_supported


async def container_action(
    container_name: str,
    action: str,
    preferred_runtime: str = "",
    lab_dir: Path | None = None,
    node_name: str = "",
) -> runner.CommandResult:
    """Start/stop/restart/pause/unpause one lab node.

    start/stop/restart go through `containerlab <action> --node` (0.77+) when
    the lab has a clab.yml, so the node's links are parked and restored
    instead of torn down. Otherwise — pause/unpause, older containerlab, no
    clab.yml — the container runtime acts directly, and a start/restart is
    followed by `containerlab apply` (when available) to re-create the links.
    """
    if action not in NODE_ACTIONS:
        return runner.CommandResult(2, "", f"Unsupported node action {action!r}")
    clab_topology = (lab_dir / "clab.yml") if lab_dir else None
    if (
        node_name
        and action in {"start", "stop", "restart"}
        and clab_topology
        and clab_topology.is_file()
        and await _clab_supports_node_lifecycle()
    ):
        args = [action, "-t", str(clab_topology), "--node", node_name]
        if preferred_runtime:
            args += ["--runtime", preferred_runtime]
        result = await runner._run_external("containerlab", args)
        runner._clear_status_cache()
        return result
    runtime_bin = runner.container_runtime_binary(preferred_runtime)
    if not runtime_bin:
        return runner.CommandResult(127, "", "No docker/podman container runtime found on PATH")
    result = await runner._run_external(runtime_bin, [action, container_name])
    if result.code != 0 and action in {"start", "restart"} and "paused" in result.stderr.lower():
        # `docker start` refuses paused containers; resuming is what the user
        # meant, so do that instead of surfacing docker's hint verbatim.
        result = await runner._run_external(runtime_bin, ["unpause", container_name])
    runner._clear_status_cache()
    if result.code != 0 or action in {"stop", "pause", "unpause"}:
        return result
    if clab_topology and clab_topology.is_file():
        if await _clab_supports_apply():
            reconcile = await runner._run_external("containerlab", ["apply", "-t", str(clab_topology)])
            runner._clear_status_cache()
            if reconcile.code != 0:
                return runner.CommandResult(
                    result.code,
                    result.stdout,
                    f"{action} succeeded, but link reconciliation failed:\n{reconcile.stderr or reconcile.stdout}",
                )
        else:
            return runner.CommandResult(
                result.code,
                result.stdout,
                f"{action} succeeded, but this containerlab release cannot reconcile links "
                "(`containerlab apply` needs 0.77+): the node came back with only its mgmt "
                "interface. Recreate its links with `containerlab tools veth create` or "
                "redeploy the lab, then rerun netlab initial for the node.",
            )
    return result


async def container_interfaces(container_name: str, preferred_runtime: str = "") -> list[dict[str, Any]]:
    """Read Linux interface state/counters from a running Docker or Podman container."""
    runtime_bin = runner.container_runtime_binary(preferred_runtime)
    if not runtime_bin:
        return []
    try:
        proc = await asyncio.create_subprocess_exec(
            runtime_bin,
            "exec",
            container_name,
            "ip",
            "-j",
            "-s",
            "link",
            "show",
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        stdout, _ = await proc.communicate()
        if proc.returncode != 0:
            return []
        value = json.loads(stdout.decode())
        return value if isinstance(value, list) else []
    except (FileNotFoundError, json.JSONDecodeError):
        return []


_TC_MARKER = "__netlab_ui_tc__"
_USAGE_MARKER = "__netlab_ui_usage__"
# The container's own cgroup (v2), as "<key> <value>" lines. Files missing in
# an image, on cgroup v1 or in a shared cgroup namespace are left out.
_USAGE_SCRIPT = (
    "cd /sys/fs/cgroup 2>/dev/null && {"
    " cat cpu.stat;"
    " for f in memory.current memory.max pids.current; do [ -r $f ] && echo $f $(cat $f); done;"
    " grep '^inactive_file ' memory.stat; } 2>/dev/null"
)


async def container_link_snapshot(
    container_name: str, preferred_runtime: str = ""
) -> tuple[list[dict[str, Any]], str, str]:
    """Interfaces (as :func:`container_interfaces`), the ``tc qdisc show`` text
    and the cgroup's CPU/memory counters (``_USAGE_SCRIPT``), read with one
    exec. Falls back to interfaces only when the image has no ``sh``; the qdisc
    text is empty when it has no ``tc``."""
    runtime_bin = runner.container_runtime_binary(preferred_runtime)
    if not runtime_bin:
        return [], "", ""
    script = (
        f"ip -j -s link show && echo {_TC_MARKER} && (tc qdisc show 2>/dev/null || true);"
        f" echo {_USAGE_MARKER}; {_USAGE_SCRIPT}; true"
    )
    try:
        proc = await asyncio.create_subprocess_exec(
            runtime_bin,
            "exec",
            container_name,
            "sh",
            "-c",
            script,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        stdout, _ = await proc.communicate()
    except FileNotFoundError:
        return [], "", ""
    links_text, marker, rest = stdout.decode(errors="replace").partition(_TC_MARKER)
    qdisc_text, _, usage_text = rest.partition(_USAGE_MARKER)
    if proc.returncode != 0 or not marker:
        return await container_interfaces(container_name, preferred_runtime), "", ""
    try:
        value = json.loads(links_text)
    except json.JSONDecodeError:
        return [], "", ""
    return (value if isinstance(value, list) else []), qdisc_text, usage_text


async def set_interface_state(
    container_name: str, interface: str, up: bool, preferred_runtime: str = ""
) -> runner.CommandResult:
    """`ip link set <interface> up|down` inside a running container."""
    runtime_bin = runner.container_runtime_binary(preferred_runtime)
    if not runtime_bin:
        return runner.CommandResult(code=127, stdout="", stderr="no container runtime (docker/podman) found")
    proc = await asyncio.create_subprocess_exec(
        runtime_bin,
        "exec",
        container_name,
        "ip",
        "link",
        "set",
        "dev",
        interface,
        "up" if up else "down",
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    out, err = await proc.communicate()
    return runner.CommandResult(
        code=proc.returncode or 0, stdout=out.decode(errors="replace"), stderr=err.decode(errors="replace")
    )
