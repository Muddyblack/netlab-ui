# Upgrading `@containerlab/clab-ui` 0.3.2 → 0.5.0

Branch: `upgrade/clab-ui-0.5.0`. Status: **assessment only, the app does not build on this branch yet.**
`frontend/package.json` is bumped to 0.5.0, our 11 patches are parked in `frontend/patches-0.3.2-archive/`
(patch-package ignores that folder) and `frontend/patches/` is empty.

## What changed upstream (from the 0.5.0 package and its INTEGRATORS.md)

- **Big redesign / "one UI" model:** a `workspace` family of entries (navigation rail, document tabs, editor,
  settings, login, dialogs, terminal, overview, empty state) and `App` `slots` (`header`, `sidebar`, `content`,
  `emptyState`). Hosts are told to use these instead of poking at the DOM, which is what our portals do today.
- **c9s (Kubernetes) lab hosts:** `C9sDeployFields`, `LabHostProfile`, `labHostStore`, c9s-aware explorer
  commands, and "API Server · c9s" tags. For netlab this is mostly additive: it only matters if we want to
  surface c9s labs, which netlab does not generate.
- **Host contract grew:** `openLabFile`, `labOperations`, `planApply`, `tailscaleStatus`, `runNodesAction`,
  `sendNodeTerminalInput`, `editorData`, lab guide (`*.clab.md`), unified undo history, `focusNode`,
  lifecycle options (`LabLifecycleOptions`), node "box" appearance.
- Package is smaller (25 MB → 9.8 MB) and re-chunked (51 → 140 chunks).

## Why the patches cannot just be re-applied

Our patches edit the minified, content-hashed chunks (`chunk-WM5ZW3ZW.js`, …). Every hash changed, so all 11 fail
to apply (verified with `patch --dry-run`). They have to be re-authored against 0.5.0, or dropped where upstream
now covers the need.

| Patch (0.3.2) | What it does | Status on 0.5.0 |
|---|---|---|
| 001 initial | root re-exports, lead palette tab order, split-view timing | **Ported**: exports in `001+exports`, the rest in `002+netlab-host-extensions`. The Save-enabled fix is upstream now |
| 002 lifecycle-context | extra footer actions + lab name in the lifecycle modal | **Ported** |
| 003 editor-host-fields | `extraData.hostFields` for custom editor tabs | **Ported** |
| 004 link-actions | link context-menu "Take link down / up" | **Ported** (`runLinkAction` on the host) |
| 005 runtime-link-status | keep edge `linkStatus` in step with the class | **Ported** |
| 006 sticky-tab-request | apply a tab request once, and last | **Ported** |
| 007 node-config-files | node "Config Files" context-menu item | **Ported** (kept, because `openLabFile` is for files a topology references, not netlab's generated configs) |
| 008 freehand-annotation | freehand sketch annotation type + `freehand` API | **Ported** |
| 009 phone-panel | phone panel sizing | **Partly upstream** (panel starts closed); width fit ported |
| 010 lazy-elk | load `elkjs` lazily | **Dropped**: upstream already lazy-loads the auto-layout chunk |
| 011 netlab-action-icons | icons for `netlab.*` actions | **Ported** |

Correction: an earlier version of this table said several hooks were gone (`customPaletteTabs`, requested tab). That
came from searching only `dist/chunks`; the main code now lives in `dist/index.js`. They are present.

## Typecheck on 0.5.0 with no patches: 111 errors in 27 files

Almost all are one root cause: things we import from the package root are no longer public exports.

- Stores/hooks: `useNodes` (15 uses), `useEdges`, `useIsLocked`, `useTopoViewerActions`
- Form kit used by our node editor tabs and module editors: `PanelSection`, `PanelAddSection`, `InputField`,
  `SelectField`, `ColorField`, `KeyValueList`, `DynamicList`, `FilterableDropdown`, `IconSelectorModal`,
  `IconPreview`, `generateEncodedSVG`, `NodeEditorTabProps`, `NodeEditorData`, `NodeType`
- Host: `openNodeConfigs` replaced by `openLabFile` (`createHost.ts`), `createDemoHost.ts` misses new required members

Those symbols still exist in `dist/**/*.d.ts` but only via deep paths, which AGENTS.md forbids. Options:
ask upstream to export them, add a small re-export patch, or rebuild the few form fields ourselves.
Worst hit files: `NetlabBasicTab` (21), `ModuleAttributeForms` (13), `SketchToolbar` (10), `NetlabAdvancedTab` (7).

## Effort estimate

| Phase | Work | Rough size |
|---|---|---|
| 1. Compile again | fix imports, host contract, resolve how to get the form kit and `useNodes` | 1-2 days |
| 2. Re-author small patches (005, 006, 009, 010, 011) | one-hunk changes in new chunks | 0.5 day |
| 3. Freehand, link actions, host fields (003, 004, 008) | real work in new bundles; freehand is the risky one | 2-3 days |
| 4. Adopt the new shell (rail, slots, document tabs) instead of DOM portals | our tabs bar, file editor, UnitsDock, assistant tab, phone layout, Playwright showcase all touch this | 3-5 days |
| 5. Optional: c9s, lab guides, `labOperations`, apply plan | additive | as wanted |

Minimum viable (phases 1-3, keep our current shell): **about a week**. Full adoption of the redesign: **2-3 weeks**,
including regenerating `docs/showcase`. Biggest risk: we keep patching minified bundles, so every upstream
release costs this again. Better long term is upstreaming `onLinkAction`, `hostFields`, freehand and the
exports, so each upgrade is a version bump.

## Next steps

1. Decide: minimal compile-fix first, or go straight to the new shell.
2. Ask upstream (srl-labs/containerlab-app) to export the form kit and stores.
3. Re-author patches in the order above; `npx patch-package @containerlab/clab-ui --append <name>`.

## Themes (clab-ui 0.5 appearance system)

clab-ui 0.5 ships 18 theme presets plus custom/imported themes, stored under the `clab-standalone-*` localStorage
keys. `frontend/src/theme.ts` now reads and paints that appearance (`applyStandaloneAppearance`) instead of a bare
light/dark flag, and Settings → General embeds clab-ui's `AppearanceSettingsContent` (exported by patch 003).
Our own `--netlab-ui-on-*` / status-shade variables are still applied per light/dark mode on top of the theme.
Known limit: `index.html` pins the orange accent (`--vscode-button-background` etc. with `!important`), so a
theme's own accent colour does not reach buttons; that is deliberate netlab branding.
