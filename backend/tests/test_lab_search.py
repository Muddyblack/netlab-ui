from netlab_ui.services.lenses import search

TRANSFORMED = {
    "nodes": {
        "r1": {
            "id": 1,
            "device": "frr",
            "module": ["ospf", "bgp"],
            "bgp": {"as": 65001},
            "mgmt": {"ifname": "eth0", "ipv4": "192.168.121.101"},
            "loopback": {"ifname": "lo", "ipv4": "10.0.0.1/32", "type": "loopback"},
            "interfaces": [
                {"ifname": "eth1", "ipv4": "10.1.0.1/30", "neighbors": [{"node": "r2", "ifname": "eth1"}]},
            ],
            "vlans": {"red": {"id": 10}},
        },
        "r2": {
            "id": 2,
            "device": "eos",
            "module": ["ospf"],
            "bgp": {"as": 65002},
            "interfaces": [{"ifname": "eth1", "ipv4": "10.1.0.2/30", "neighbors": [{"node": "r1"}]}],
            "vrfs": {"blue": {"rd": "65002:1"}},
        },
    },
    "groups": {"core": {"members": ["r1", "r2"]}, "_internal": {"members": ["r1"]}},
}


def titles(query):
    return [(hit["kind"], hit["title"]) for hit in search.search(TRANSFORMED, query)]


def test_exact_address_ranks_before_its_subnet_neighbours():
    hits = search.search(TRANSFORMED, "10.1.0.2")
    assert hits[0]["title"] == "10.1.0.2/30" and hits[0]["nodes"] == ["r2", "r1"]
    assert ("ip", "10.1.0.1/30") in titles("10.1.0.2")  # same subnet
    assert ("ip", "10.0.0.1/32") not in titles("10.1.0.2")


def test_prefix_finds_every_address_inside_it():
    assert {t for _k, t in titles("10.0.0.0/8")} == {"10.0.0.1/32", "10.1.0.1/30", "10.1.0.2/30"}
    assert titles("192.168.121.101") == [("ip", "192.168.121.101")]


def test_as_vlan_and_numbers():
    assert titles("as 65001") == [("as", "AS 65001")]
    assert titles("AS65002") == [("as", "AS 65002")]
    assert ("vlan", "VLAN red") in titles("10")
    assert ("node", "r2") in titles("2")


def test_shared_facts_are_merged_with_all_their_nodes():
    ospf = next(hit for hit in search.search(TRANSFORMED, "ospf") if hit["kind"] == "module")
    assert ospf["nodes"] == ["r1", "r2"] and ospf["detail"].startswith("2 nodes")
    assert [m["title"] for m in search.modules(TRANSFORMED)] == ["ospf", "bgp"]


def test_kind_prefix_restricts_and_lists():
    assert titles("module:") == [("module", "ospf"), ("module", "bgp")]
    assert titles("vrf:blu") == [("vrf", "VRF blue")]
    assert titles("group:") == [("group", "core")]  # internal groups hidden
    assert titles("device:eos") == [("device", "eos")]
    assert titles("") == []


def test_labs_are_found_in_a_workspace_under_a_hidden_directory(tmp_path):
    from netlab_ui.app.lab import common

    workspace = tmp_path / ".work" / "dist" / "labs"
    (workspace / "fabric").mkdir(parents=True)
    (workspace / "fabric" / "topology.yml").write_text("nodes: [r1]\n")
    (workspace / ".hidden").mkdir()
    (workspace / ".hidden" / "topology.yml").write_text("nodes: [r1]\n")
    assert common.topology_candidates(workspace) == [workspace / "fabric" / "topology.yml"]


def test_other_yaml_files_in_a_workspace_are_not_labs(tmp_path):
    """A VS Code workspace is any project folder: playbooks, CI files and the like are not labs."""
    from netlab_ui.app.lab import common

    labs = {
        "list.yml": "nodes: [r1]\n",
        "dotted.yml": "provider: clab\nnodes.r1.device: frr\n",
        "groups.yml": "groups:\n  _auto_create: True\n  x: {members: [r1]}\n",
        "links-only.yaml": "links: [r1-r2]\n",
        "broken.yml": "nodes: [r1\n",
        "new/topology.yml": "",
    }
    others = {
        "mkdocs.yml": "site_name: x\nnav:\n  nodes: a.md\n",
        "play.yml": "- hosts: all\n  tasks: []\n",
        "docker-compose.yml": "services: {}\n",
        "node_modules/pkg/topology.yml": "nodes: [r1]\n",
        "units/pair.yml": "nodes: [r1]\n",
    }
    for name, text in {**labs, **others}.items():
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text(text)
    assert {str(p.relative_to(tmp_path)) for p in common.topology_candidates(tmp_path)} == set(labs)


def test_mcp_address_is_one_every_agent_can_dial(monkeypatch):
    from netlab_ui.services.assistant.config import mcp_base_url

    monkeypatch.delenv("NETLAB_APP_ASSISTANT_MCP_URL", raising=False)
    assert mcp_base_url("http://lab-1a2b.localhost:4321/") == "http://127.0.0.1:4321/mcp"
    assert mcp_base_url("http://localhost:4321/") == "http://localhost:4321/mcp"
    assert mcp_base_url("https://labs.example.com/") == "https://labs.example.com/mcp"


def test_lab_name_matches_the_parsed_topology(tmp_path):
    from netlab_ui.app.contract import commands

    path = tmp_path / "My_Lab" / "topology.yml"
    path.parent.mkdir()
    for text in (
        "nodes: [r1]\n",
        "name: core\nnodes: [r1]\n",
        "name: 'core-1'   # comment\nnodes: [r1]\n",
        "name: null\nnodes: [r1]\n",
        "name: 12\nnodes: [r1]\n",
        "name: true\nnodes: [r1]\n",
        "name:\n  core\nnodes: [r1]\n",
        '"name": core\nnodes: [r1]\n',
        "{name: core, nodes: [r1]}\n",
        "nodes:\n  r1:\n    name: other\n",
        "message: |\n  name: other\nnodes: [r1]\n",
        "",
    ):
        path.write_text(text)
        assert commands.lab_name(str(path)) == commands.load_topology(str(path)).name, text
