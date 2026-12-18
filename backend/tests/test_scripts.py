"""Tests for host script button endpoints and scriptButtonAnnotations persistence."""

from __future__ import annotations

import hashlib
from pathlib import Path

from fastapi.testclient import TestClient

from netlab_ui.app.contract import commands
from netlab_ui.app.main import app
from netlab_ui.services import annotations as ann_store
from netlab_ui.services import workspaces as ws_store


def _setup_lab(tmp_path: Path, monkeypatch) -> tuple[TestClient, str]:
    ws = tmp_path / "ws"
    lab_dir = ws / "demo"
    lab_dir.mkdir(parents=True)
    topo = lab_dir / "topology.yml"
    topo.write_text("defaults:\n  device: linux\nnodes:\n  r1: {}\n")
    monkeypatch.setattr(ws_store, "load", lambda: [str(ws)])

    client = TestClient(app)
    res = client.post("/api/topology/sessions", json={"topologyPath": str(topo)})
    assert res.status_code == 200
    session_id = res.json()["sessionId"]
    return client, session_id


def test_script_button_annotations_roundtrip(tmp_path: Path, monkeypatch):
    ws = tmp_path / "ws"
    ws.mkdir()
    topo = ws / "topology.yml"
    topo.write_text("defaults:\n  device: linux\nnodes:\n  r1: {}\n")
    monkeypatch.setattr(ws_store, "load", lambda: [str(ws)])

    buttons = [
        {
            "id": "btn-1",
            "label": "Ping",
            "position": {"x": 100, "y": 200},
            "script": "echo ok",
            "output": "dialog",
        }
    ]
    commands._set_annotations(str(topo), {"payload": {"scriptButtonAnnotations": buttons}})
    loaded = ann_store.load(topo)
    assert loaded["scriptButtonAnnotations"] == buttons


def test_describe_and_run_inline_script(tmp_path: Path, monkeypatch):
    client, session_id = _setup_lab(tmp_path, monkeypatch)

    script = "echo hello-from-script\necho warn >&2\n"
    desc_res = client.post(
        "/api/lab/scripts/describe",
        json={"sessionId": session_id, "script": script},
    )
    assert desc_res.status_code == 200
    desc = desc_res.json()
    expected_sha = hashlib.sha256(script.encode("utf-8")).hexdigest()
    assert desc["kind"] == "inline"
    assert desc["sha256"] == expected_sha
    assert desc["foreign"] is False
    assert desc["content"] == script

    run_res = client.post(
        "/api/lab/scripts/run",
        json={"sessionId": session_id, "script": script, "expectedSha256": expected_sha},
    )
    assert run_res.status_code == 200
    body = run_res.json()
    assert body["exitCode"] == 0
    assert "hello-from-script" in body["stdout"]
    assert "warn" in body["stderr"]
    assert body["timedOut"] is False
    assert body["cancelled"] is False


def test_describe_and_run_file_script_and_sha_mismatch(tmp_path: Path, monkeypatch):
    client, session_id = _setup_lab(tmp_path, monkeypatch)
    script_file = tmp_path / "ws" / "demo" / "check.sh"
    script_file.write_text("#!/usr/bin/env bash\necho from-file\n")

    desc_res = client.post(
        "/api/lab/scripts/describe",
        json={"sessionId": session_id, "scriptPath": "check.sh"},
    )
    assert desc_res.status_code == 200
    desc = desc_res.json()
    assert desc["kind"] == "file"
    assert desc["resolvedPath"] == str(script_file.resolve())

    # Stale expectedSha256 must be rejected with 409.
    stale_res = client.post(
        "/api/lab/scripts/run",
        json={"sessionId": session_id, "scriptPath": "check.sh", "expectedSha256": "0" * 64},
    )
    assert stale_res.status_code == 409

    ok_res = client.post(
        "/api/lab/scripts/run",
        json={"sessionId": session_id, "scriptPath": "check.sh", "expectedSha256": desc["sha256"]},
    )
    assert ok_res.status_code == 200
    assert "from-file" in ok_res.json()["stdout"]


def test_script_path_outside_workspace_is_rejected(tmp_path: Path, monkeypatch):
    client, session_id = _setup_lab(tmp_path, monkeypatch)
    outside = tmp_path / "outside.sh"
    outside.write_text("echo nope\n")

    res = client.post(
        "/api/lab/scripts/describe",
        json={"sessionId": session_id, "scriptPath": str(outside)},
    )
    assert res.status_code == 403
