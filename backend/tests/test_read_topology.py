"""``read_topology`` serves the live polls: parse once, and again only after a change."""

import asyncio

from netlab_ui.app.contract import commands


def _read(path):
    return asyncio.run(commands.read_topology(str(path)))


def test_parses_again_only_after_a_change(tmp_path, monkeypatch):
    path = tmp_path / "topology.yml"
    path.write_text("name: lab\nnodes: [r1]\n")
    parsed = []
    load = commands.load_topology
    monkeypatch.setattr(commands, "load_topology", lambda p: parsed.append(p) or load(p))

    assert _read(path) is _read(path)
    assert len(parsed) == 1

    path.write_text("name: lab\nnodes: [r1, r2]\n")
    assert [node.name for node in _read(path).nodes] == ["r1", "r2"]
    assert len(parsed) == 2


def test_editing_does_not_change_the_shared_topology(tmp_path):
    path = tmp_path / "topology.yml"
    path.write_text("name: lab\nnodes: [r1]\n")
    shared = _read(path)
    edited = commands.load_topology(str(path))
    edited.nodes.clear()
    assert [node.name for node in shared.nodes] == ["r1"]


def test_keeps_a_bounded_number_and_accepts_missing_files(tmp_path):
    for index in range(commands._READ_CACHE_SIZE + 4):
        path = tmp_path / f"lab{index}.yml"
        path.write_text("nodes: [r1]\n")
        _read(path)
    assert len(commands._read_cache) <= commands._READ_CACHE_SIZE
    assert _read(tmp_path / "gone.yml").name == "gone"
