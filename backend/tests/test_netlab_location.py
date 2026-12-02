from pathlib import Path

from netlab_ui.services.netlab import location


def test_configured_netlab_wins_and_prepends_its_bin(tmp_path, monkeypatch):
    config = tmp_path / "config.json"
    bin_dir = tmp_path / "netlab-venv" / "bin"
    bin_dir.mkdir(parents=True)
    netlab = bin_dir / "netlab"
    netlab.write_text("#!/usr/bin/python3\n")
    monkeypatch.setenv(location.CONFIG_ENV, str(config))
    monkeypatch.setenv("PATH", "/usr/bin")

    location.set_configured_bin(str(netlab))
    resolved = location.resolve()

    assert resolved.source == "config"
    assert resolved.bin_path == str(netlab)
    assert location.child_path().split(":")[0] == str(bin_dir)


def test_clear_config_falls_back_to_environment(tmp_path, monkeypatch):
    config = tmp_path / "config.json"
    env_netlab = tmp_path / "netlab"
    env_netlab.write_text("#!/usr/bin/python3\n")
    monkeypatch.setenv(location.CONFIG_ENV, str(config))
    monkeypatch.setenv(location.BIN_ENV, str(env_netlab))

    location.set_configured_bin("/some/override")
    location.set_configured_bin(None)

    assert location.resolve().source == "env"
    assert location.resolve().bin_path == str(env_netlab)


def test_netsim_probe_uses_selected_interpreter(tmp_path, monkeypatch):
    package_dir = tmp_path / "site" / "netsim"
    package_dir.mkdir(parents=True)
    fake_python = tmp_path / "python"
    fake_python.write_text("")
    monkeypatch.setattr(location, "target_python", lambda: str(fake_python))
    monkeypatch.setattr(
        location,
        "resolve",
        lambda: location.Resolution(None, "path", "netlab", "/bin/netlab", True, "/bin"),
    )

    class Result:
        returncode = 0
        stdout = f'{{"packageDir": "{package_dir}", "version": "26.07"}}'

    calls: list[list[str]] = []

    def run(argv, **_kwargs):
        calls.append(argv)
        return Result()

    monkeypatch.setattr(location.subprocess, "run", run)
    location._probe_netsim.cache_clear()

    assert location.netsim_package_dir() == Path(package_dir)
    assert calls[0][0] == str(fake_python)


def _fake_netlab(root: Path, *, venv: bool) -> Path:
    bin_dir = root / "bin"
    bin_dir.mkdir(parents=True)
    netlab = bin_dir / "netlab"
    netlab.write_text("#!/usr/bin/python3\n")
    if venv:
        (root / "pyvenv.cfg").write_text("home = /usr/bin\n")
    return netlab


def test_netlab_in_a_venv_tells_its_children_so(tmp_path, monkeypatch):
    # netlab's `install ansible|netmiko|grpc` scripts install into $VIRTUAL_ENV without sudo;
    # without the variable they run `sudo python3 -m pip` on the system interpreter and PEP 668
    # refuses (externally-managed-environment).
    from netlab_ui.services.netlab import runner

    netlab = _fake_netlab(tmp_path / "netlab-venv", venv=True)
    monkeypatch.setenv(location.CONFIG_ENV, str(tmp_path / "config.json"))
    monkeypatch.setenv(location.BIN_ENV, str(netlab))
    monkeypatch.setenv("VIRTUAL_ENV", "/the/backend/venv")  # e.g. uvicorn started from an activated venv

    assert location.venv_root() == str(tmp_path / "netlab-venv")
    assert runner._child_env()["VIRTUAL_ENV"] == str(tmp_path / "netlab-venv")


def test_netlab_outside_a_venv_does_not_inherit_the_backends(tmp_path, monkeypatch):
    from netlab_ui.services.netlab import runner

    netlab = _fake_netlab(tmp_path / "usr-local", venv=False)
    monkeypatch.setenv(location.CONFIG_ENV, str(tmp_path / "config.json"))
    monkeypatch.setenv(location.BIN_ENV, str(netlab))
    monkeypatch.setenv("VIRTUAL_ENV", "/the/backend/venv")

    assert location.venv_root() is None
    assert "VIRTUAL_ENV" not in runner._child_env()


def test_a_symlinked_netlab_is_found_in_its_venv(tmp_path, monkeypatch):
    # pipx and `uv tool` put a symlink in ~/.local/bin; the venv (pyvenv.cfg, ansible-playbook) is behind it.
    from netlab_ui.services.netlab import runner

    netlab = _fake_netlab(tmp_path / "pipx/venvs/networklab", venv=True)
    link_dir = tmp_path / "local/bin"
    link_dir.mkdir(parents=True)
    (link_dir / "netlab").symlink_to(netlab)
    monkeypatch.setenv(location.CONFIG_ENV, str(tmp_path / "config.json"))
    monkeypatch.setenv(location.BIN_ENV, str(link_dir / "netlab"))
    monkeypatch.setenv("PATH", "/usr/bin")

    resolved = location.resolve()
    assert resolved.bin_path == str(link_dir / "netlab")
    assert resolved.bin_dir == str(netlab.parent)
    assert location.venv_root() == str(tmp_path / "pipx/venvs/networklab")
    assert location.child_path().split(":")[0] == str(netlab.parent)
    assert runner._child_env()["VIRTUAL_ENV"] == str(tmp_path / "pipx/venvs/networklab")
