"""Which shell the terminals start when netlab-ui runs on this machine."""

from types import SimpleNamespace

import pytest

from netlab_ui.services import host


@pytest.fixture(autouse=True)
def account(monkeypatch):
    monkeypatch.setattr(host, "reachable", lambda: False)
    monkeypatch.setattr(host.pwd, "getpwuid", lambda _uid: SimpleNamespace(pw_shell="/bin/sh"))
    monkeypatch.setenv("SHELL", "/some/bash")


def test_uses_the_shell_from_the_environment(monkeypatch):
    monkeypatch.delenv("IN_NIX_SHELL", raising=False)
    assert host.login_shell() == "/some/bash"


def test_a_nix_shell_does_not_replace_the_accounts_shell(monkeypatch):
    monkeypatch.setenv("IN_NIX_SHELL", "impure")
    assert host.login_shell() == "/bin/sh"
