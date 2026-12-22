from netlab_ui.app.lab.common import is_lab_running


def test_a_lab_running_in_a_folder_does_not_mark_its_subfolders_running():
    status = {"default": {"dir": "/home/u/labs", "name": "ffff"}}
    assert is_lab_running("/home/u/labs/topology.yml", "ffff", "topology", status)
    assert not is_lab_running("/home/u/labs/stp/08.yml", "08", "08", status)
    assert not is_lab_running("/home/u/labs-other/topology.yml", "x", "topology", status)


def test_the_topology_file_decides_when_netlab_reports_it():
    status = {"default": {"dir": "/w/fabric", "topology": "topology.yml"}}
    assert is_lab_running("/w/fabric/topology.yml", "fabric", "topology", status)
    assert not is_lab_running("/w/fabric/other.yml", "other", "other", status)


def test_the_name_only_counts_without_a_location():
    assert is_lab_running("/w/a/topology.yml", "fabric", "topology", {"fabric": {"status": "running"}})
    assert not is_lab_running("/w/a/topology.yml", "fabric", "topology", {"x": {"name": "fabric", "dir": "/w/b"}})
