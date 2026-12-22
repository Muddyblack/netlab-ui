import type { UnitInfo } from "../../../panels/UnitsDock";

/** Node data keys that are canvas view-state injected by the snapshot, not
 * netlab attributes — they must never leak into the unit's YAML. Group
 * membership and styling are captured separately (in the unit's sidecar). */
export const VIEW_STATE_KEYS = new Set([
  "id",
  "name",
  "type",
  "label",
  "state",
  "device",
  "kind",
  "role",
  "topoViewerRole",
  "group",
  "groupId",
  "icon",
  "iconColor",
  "extraData",
  "level",
  "width",
  "height",
  "backgroundColor",
  "borderColor",
  "borderWidth",
  "borderStyle",
  "borderRadius",
  "zIndex"
]);

/** Names of units that (transitively) include `name` — offering those as
 * includes for `name` would create a cycle if the user is redefining it. */
export function unitsIncluding(name: string, templates: UnitInfo[]): Set<string> {
  const out = new Set<string>();
  const includesOf = (t: UnitInfo): string[] => (t.includes || []).map((i) => i.template);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of templates) {
      if (out.has(t.name)) continue;
      if (includesOf(t).some((inc: string) => inc === name || out.has(inc))) {
        out.add(t.name);
        grew = true;
      }
    }
  }
  return out;
}
