"""Lab guides: a Markdown file next to the topology, shown in clab-ui's Guide tab.

``topology.yml`` has its guide in ``topology.guide.md``. The UI renders it step by
step and runs its code blocks; here it is only found, read and created.
"""

from __future__ import annotations

from pathlib import Path

GUIDE_SUFFIX = ".guide.md"
# The guide travels with every snapshot; anything larger is not a guide.
MAX_GUIDE_BYTES = 1_000_000


def guide_path(topology_path: str | Path) -> Path:
    path = Path(topology_path)
    return path.with_name(f"{path.stem}{GUIDE_SUFFIX}")


def read(topology_path: str | Path) -> dict[str, str] | None:
    """The guide as clab-ui's snapshot carries it. ``None`` without one, or when
    it cannot be read: a broken guide must not keep the lab from opening."""
    path = guide_path(topology_path)
    try:
        if not path.is_file() or path.stat().st_size > MAX_GUIDE_BYTES:
            return None
        content = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None
    return {"fileName": path.name, "content": content}


def create(topology_path: str | Path, content: str) -> None:
    """Write a new guide; never replaces one."""
    path = guide_path(topology_path)
    try:
        with path.open("x", encoding="utf-8") as file:
            file.write(content)
    except FileExistsError as exc:
        raise ValueError(f"{path.name} already exists") from exc
