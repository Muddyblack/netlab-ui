"""Terminals the client runs itself (VS Code's own terminal)."""

import pytest
from fastapi.testclient import TestClient

from netlab_ui.app.lab import common
from netlab_ui.app.main import app
from netlab_ui.services import host
from netlab_ui.services.assistant.config import mcp_token
from netlab_ui.services.netlab import runner


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(common, "session_path", lambda _sid: str(tmp_path / "topology.yml"))
    monkeypatch.setattr(host.shutil, "which", lambda name, **_kw: f"/usr/bin/{name}")
    monkeypatch.setattr(host, "login_shell", lambda: "/bin/zsh")
    return TestClient(app, client=("127.0.0.1", 1))


def spec(client, **body):
    return client.post("/api/shell/spec", json={"sessionId": "s", **body})


def test_a_plain_terminal_is_the_users_default_shell_in_the_labs_folder(client, tmp_path):
    result = spec(client, kind="terminal").json()
    assert result["argv"] == [] and result["cwd"] == str(tmp_path)


def test_a_node_shell_runs_netlab_connect_in_the_labs_folder(client, monkeypatch, tmp_path):
    monkeypatch.setattr(runner, "connect_argv", lambda node: ["netlab", "connect", node])
    result = spec(client, kind="shell", target="r1").json()
    assert result["argv"] == ["netlab", "connect", "r1"]
    assert result["cwd"] == result["env"]["PWD"] == str(tmp_path)


def test_an_agent_is_connected_to_the_lab_and_leaves_a_shell(client):
    result = spec(client, kind="agent", target="codex").json()
    assert result["name"] == "Codex"
    assert result["argv"][0] == "/bin/sh" and result["argv"][3:5] == ["/bin/zsh", "/usr/bin/codex"]
    assert result["env"]["NETLAB_MCP_TOKEN"] == mcp_token()
    assert mcp_token() not in " ".join(result["argv"])


def test_unknown_agents_and_other_machines_are_refused(client, monkeypatch):
    assert spec(client, kind="agent", target="nope").status_code == 404
    monkeypatch.setattr("netlab_ui.app.auth.auth_enabled", lambda: False)
    remote = TestClient(app, client=("192.0.2.1", 1))
    assert spec(remote, kind="terminal").status_code == 403
