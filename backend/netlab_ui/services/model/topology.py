"""The netlab *source* model: a structured, in-memory representation of a netlab
topology that the UI edits.

This is the single source of truth for authoring. It deliberately holds **only
declarative intent** — nodes, links, groups, defaults, modules — and never any
layout/coordinate data (those live in the annotations sidecar, see
``services/annotations``). Serializing this model yields a clean netlab
``topology.yml`` that ``netlab create`` validates.

The model is intentionally permissive: netlab accepts a wide range of shorthand
(a node value may be ``null``/``{}``, a link may be a string like ``r1-r2`` or a
rich dict). We preserve arbitrary extra attributes in ``attrs`` so we never lose
data we don't explicitly understand.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class Node:
    """A netlab node. ``device`` is optional — netlab falls back to the group or
    global default device when it is omitted."""

    name: str
    device: str | None = None
    # Anything else under the node (module config, custom attributes, mgmt, ...).
    attrs: dict[str, Any] = field(default_factory=dict)


@dataclass
class Link:
    """A netlab link.

    netlab links are flexible. We keep a normalized list of endpoint node names
    in ``endpoints`` (covering both the ``r1-r2`` string form and the
    ``interfaces:`` list form) and stash everything else in ``attrs`` so rich
    links (per-interface settings, prefixes, link-level module config) survive a
    round-trip untouched.
    """

    endpoints: list[str] = field(default_factory=list)
    attrs: dict[str, Any] = field(default_factory=dict)


@dataclass
class Group:
    """A netlab group.

    ``members`` may reference **node names or other group names** — that is how
    netlab expresses nested groups, and it is exactly what the Templates feature
    relies on. ``module`` and any other shared attributes flow down to members
    (precedence: node > inner group > outer group > defaults).
    """

    name: str
    members: list[str] = field(default_factory=list)
    module: list[str] = field(default_factory=list)
    attrs: dict[str, Any] = field(default_factory=dict)
    # Written as netlab's short form (``core: [r1, r2]``); kept on save while
    # the group still has nothing but members.
    short_form: bool = field(default=False, compare=False)


@dataclass
class Template:
    """A reusable, parameterizable sub-topology ("a room", "a house").

    A template is itself a mini netlab fragment: some nodes, the internal links
    between them, and an optional shared module list. ``includes`` lets a
    template embed other templates (a "house" = N "rooms"), enabling recursive,
    nested composition. Templates are a UI-authoring convenience — expanding one
    (see ``services/model/templates.py``) produces only plain netlab
    nodes/links/groups.
    """

    name: str
    nodes: list[Node] = field(default_factory=list)
    links: list[Link] = field(default_factory=list)
    module: list[str] = field(default_factory=list)
    # Names of other templates to embed, with an instance count each.
    includes: list[IncludeRef] = field(default_factory=list)


@dataclass
class IncludeRef:
    """Embed ``template`` ``count`` times inside another template/topology."""

    template: str
    count: int = 1


@dataclass
class Topology:
    name: str = "lab"
    # True when the file has no ``name:``. netlab then names the lab after its directory (see
    # ``default_lab_name``), and saving must not write a ``name:`` that would change that.
    name_implicit: bool = False
    provider: str | None = None
    defaults: dict[str, Any] = field(default_factory=dict)
    nodes: list[Node] = field(default_factory=list)
    links: list[Link] = field(default_factory=list)
    groups: list[Group] = field(default_factory=list)
    # Settings under ``groups:`` that are not groups (``_auto_create: True``): netlab
    # group names never start with ``_``. Kept apart so code walking ``groups`` only
    # sees groups, and written back on save.
    group_settings: dict[str, Any] = field(default_factory=dict)
    # Template *definitions*. These are not part of netlab YAML; they live in the
    # UI sidecar and are expanded into nodes/links/groups on demand.
    templates: list[Template] = field(default_factory=list)
    # Top-level attributes we don't model explicitly (module, addressing, ...).
    attrs: dict[str, Any] = field(default_factory=dict)
    # The YAML text this model was parsed from (comments, flow style, key
    # order). ``serialize.to_yaml`` merges changes into it rather than
    # emitting a fresh document, so untouched parts of the file stay as the
    # user wrote them.
    source: str | None = field(default=None, repr=False, compare=False)

    # -- convenience lookups -------------------------------------------------
    def node(self, name: str) -> Node | None:
        return next((n for n in self.nodes if n.name == name), None)

    def group(self, name: str) -> Group | None:
        return next((g for g in self.groups if g.name == name), None)

    def template(self, name: str) -> Template | None:
        return next((t for t in self.templates if t.name == name), None)

    def default(self, key: str) -> Any:
        """A ``defaults`` setting, also when written as a dotted top-level key
        (``defaults.device: linux``), which the parser keeps in ``attrs``."""
        value = self.defaults.get(key)
        return value if value is not None else self.attrs.get(f"defaults.{key}")


def default_lab_name(topology_path: str) -> str:
    """The name netlab gives a topology without ``name:``: its directory's name, letters and digits only
    and no leading digits (netlab's ``make_id``, then underscores removed), at most 12 characters, ``default`` if
    nothing is left."""
    import os
    import re

    directory = os.path.basename(os.path.dirname(os.path.realpath(topology_path)))
    ident = re.sub(r"^[0-9]*", "", re.sub(r"[^A-Za-z0-9_]", "_", directory))
    return (ident.replace("_", "") or "default")[:12]
