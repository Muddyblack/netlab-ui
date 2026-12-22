import asyncio

from netlab_ui.app.contract import commands, snapshot
from netlab_ui.app.lab import lab_copy
from netlab_ui.services import guide
from netlab_ui.services.netlab import runner
from netlab_ui.services.topology_host import NetlabTopologyHost

TOPOLOGY = "name: demo\ndefaults.device: frr\nnodes: [r1, r2]\nlinks: [r1-r2]\n"


def _lab(tmp_path):
    topology = tmp_path / "topology.yml"
    topology.write_text(TOPOLOGY)
    return topology


def _snapshot(topology, monkeypatch):
    monkeypatch.setattr(runner, "is_installed", lambda: False)
    path = str(topology)
    return asyncio.run(snapshot.build(path, commands.load_topology(path), 1))


def test_snapshot_carries_the_guide_next_to_the_topology(tmp_path, monkeypatch):
    topology = _lab(tmp_path)
    assert "guide" not in _snapshot(topology, monkeypatch)
    (tmp_path / "topology.guide.md").write_text("## Step é\n", encoding="utf-8")
    assert _snapshot(topology, monkeypatch)["guide"] == {"fileName": "topology.guide.md", "content": "## Step é\n"}


def test_unusable_guides_are_left_out(tmp_path, monkeypatch):
    topology = _lab(tmp_path)
    path = guide.guide_path(topology)
    path.mkdir()
    assert guide.read(topology) is None
    path.rmdir()
    monkeypatch.setattr(guide, "MAX_GUIDE_BYTES", 4)
    path.write_text("12345")
    assert guide.read(topology) is None


def test_create_guide_is_no_undo_step_and_keeps_redo(tmp_path):
    topology = _lab(tmp_path)
    host = NetlabTopologyHost(str(topology))
    assert host.apply_command({"command": "addNode", "payload": {"id": "r3", "name": "r3"}}).ok
    assert host.apply_command({"command": "undo"}).ok
    result = host.apply_command({"command": "createGuide", "payload": {"content": "# Hi\n"}})
    assert result.ok
    assert (tmp_path / "topology.guide.md").read_text() == "# Hi\n"
    assert not host.can_undo
    assert host.can_redo


def test_create_guide_never_replaces_one(tmp_path):
    topology = _lab(tmp_path)
    guide.guide_path(topology).write_text("mine")
    result = NetlabTopologyHost(str(topology)).apply_command({"command": "createGuide", "payload": {"content": "new"}})
    assert not result.ok
    assert "already exists" in (result.error or "")
    assert guide.guide_path(topology).read_text() == "mine"


def test_guides_are_copied_with_the_lab():
    assert guide.GUIDE_SUFFIX in lab_copy.SIDECAR_SUFFIXES
