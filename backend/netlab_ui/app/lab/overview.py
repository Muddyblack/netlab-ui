"""What the labs overview shows about a lab, without opening it: the drawing of
its topology and the CPU and memory of its running nodes."""

from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from netlab_ui.app.contract import commands
from netlab_ui.app.contract.responses.core import RuntimeUsage
from netlab_ui.app.lab import common
from netlab_ui.services import annotations as ann_store
from netlab_ui.services.model.topology import Topology
from netlab_ui.services.netlab import runner
from netlab_ui.services.netlab import runtime as runtime_state

router = APIRouter()


class LabThumbnail(BaseModel):
    """clab-ui draws thumbnails from a containerlab topology and its annotations file."""

    yaml: str
    annotations: str


class NodeUsage(RuntimeUsage):
    name: str
    nodeName: str


def _drawing(topo: Topology) -> dict:
    nodes = {node.name: {"kind": node.device or "linux"} for node in topo.nodes}
    if topo.group_settings.get("_auto_create"):
        groups = {group.name for group in topo.groups}
        for group in topo.groups:
            for member in group.members:
                if member not in groups:
                    nodes.setdefault(member, {"kind": "linux"})
    # The first node stands in for the LAN of a link with more than two.
    links = [
        {"endpoints": [f"{link.endpoints[0]}:e", f"{other}:e"]}
        for link in topo.links
        for other in link.endpoints[1:]
        if link.endpoints[0] in nodes and other in nodes
    ]
    return {"topology": {"nodes": nodes, "links": links}}


@router.get("/thumbnail", response_model=LabThumbnail)
async def lab_thumbnail(path: str):
    target, _ = await common.resolve_openable_path(path)

    def build() -> LabThumbnail:
        # JSON is YAML.
        drawing = json.dumps(_drawing(commands.load_topology(str(target))))
        return LabThumbnail(yaml=drawing, annotations=json.dumps(ann_store.load(str(target))))

    try:
        return await run_in_threadpool(build)
    except Exception as exc:
        raise HTTPException(422, "This topology cannot be drawn: it has errors.") from exc


@router.get("/usage", response_model=list[NodeUsage])
async def lab_usage(path: str):
    target, _ = await common.resolve_openable_path(path)
    try:
        containers = await runtime_state.collect(str(target), await commands.read_topology(str(target)))
    except (runner.NetlabError, runner.NetlabNotInstalled):
        return []
    return [{"name": c["name"], "nodeName": c["nodeName"], **c["usage"]} for c in containers if c.get("usage")]
