import json

import pytest
from fastapi.testclient import TestClient

from netlab_ui.app.lab import overview
from netlab_ui.app.main import app
from netlab_ui.services import workspaces


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(workspaces, "load", lambda: [str(tmp_path)])
    return TestClient(app)


def drawing(client, path):
    return json.loads(client.get("/api/lab/thumbnail", params={"path": str(path)}).json()["yaml"])["topology"]


def test_a_thumbnail_has_the_labs_nodes_and_links(client, tmp_path):
    path = tmp_path / "topology.yml"
    path.write_text("defaults.device: frr\nnodes: [r1, r2, r3]\nlinks: [r1-r2, r1-r2-r3]\n")
    topology = drawing(client, path)
    assert list(topology["nodes"]) == ["r1", "r2", "r3"]
    assert [link["endpoints"] for link in topology["links"]] == [["r1:e", "r2:e"], ["r1:e", "r2:e"], ["r1:e", "r3:e"]]


def test_nodes_created_from_groups_are_drawn(client, tmp_path):
    path = tmp_path / "topology.yml"
    path.write_text(
        "groups:\n  _auto_create: True\n  a: {members: [s1, s2]}\n  b: {members: [a, h1]}\nlinks: [s1-h1]\n"
    )
    assert set(drawing(client, path)["nodes"]) == {"s1", "s2", "h1"}


def test_broken_files_and_files_outside_a_workspace_have_none(client, tmp_path, monkeypatch):
    path = tmp_path / "topology.yml"
    path.write_text("nodes: [r1\n")
    assert client.get("/api/lab/thumbnail", params={"path": str(path)}).status_code == 422
    assert client.get("/api/lab/thumbnail", params={"path": "/etc/passwd"}).status_code == 403


def test_usage_lists_the_nodes_that_report_it(client, tmp_path, monkeypatch):
    path = tmp_path / "topology.yml"
    path.write_text("nodes: [r1, r2]\n")

    async def collect(_path, _topo):
        used = {"memoryBytes": 5, "cpuPercent": 1.5}
        return [{"name": "clab-x-r1", "nodeName": "r1", "usage": used}, {"name": "r2", "nodeName": "r2", "usage": None}]

    monkeypatch.setattr(overview.runtime_state, "collect", collect)
    rows = client.get("/api/lab/usage", params={"path": str(path)}).json()
    assert [(row["nodeName"], row["cpuPercent"]) for row in rows] == [("r1", 1.5)]
