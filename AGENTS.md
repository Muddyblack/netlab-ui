# AGENTS.md

## Commands

### Backend (Python / FastAPI)

```bash
# Run (from repo root)
uvicorn netlab_ui.app.main:app --reload --app-dir backend   # :8000

# Tests
cd backend && pytest
cd backend && pytest tests/test_contract.py::test_save_positions_command_is_layout_only  # single test

# Lint (must pass before backend work is done)
cd backend && ruff check
cd backend && ruff format --check
```

### Frontend (React / Vite)

```bash
cd frontend && npm run dev          # :5173
cd frontend && npm run build        # tsc --noEmit + vite build
cd frontend && npm run typecheck    # tsc --noEmit only
cd frontend && npm test             # node --test: src/**/*.test.ts, pure logic without a DOM
cd frontend && npm run gen:api      # regenerate src/api/generated.ts (backend must be running)
```

### Container

```bash
docker compose up -d                          # the UI image (runs the host's netlab on the host)
docker build -f packaging/docker/Dockerfile -t netlab-ui .                   # build it yourself
```

The backend checks its own `docker run` setup (`services/container_env.py`,
`GET /api/environment/container`, Settings → Environment → Container Setup).

### Nix (full stack)

```bash
nix run              # backend :8000 + frontend :5173
nix run .#backend
nix run .#frontend
nix run .#test       # pytest
nix develop          # dev shell
```

---

## Repository layout

```
netlab_ui/
  backend/             FastAPI backend — implements clab-ui's ClabUiHost contract
    netlab_ui/         the installable package (`netlab-ui` command): cli.py, config.py, service.py
      app/             API layer (routes only; logic lives in services/)
        main.py        FastAPI entrypoint; auth.py optional Basic/token auth
        contract/      /api/topology routes, commands.py, snapshot.py, responses/
        lab/           /api/lab surface, split by concern:
                         common.py (shared helpers), files.py (workspaces/files/
                         icons/fs/push events), images.py (Docker image manager),
                         lifecycle.py (up/down/status + SSE), router.py (aggregator)
        plugins/       Plugin discovery (reads from installed `netsim` package)
        assistant/ environment/ lenses/ docs/ schema/ sessions/ shell/
      services/        business logic
        annotations/   Sidecar *.netlab-ui.json read/write
        events.py      Pub/sub hub + watchfiles workspace watcher (push events)
        model/         Topology YAML parsing (ruamel round-trip)
        multiserver.py Multiserver plugin placement discovery + panel payload
        netlab/        netlab CLI wrappers (create, up, down, status…)
        assistant/     MCP server + change proposals for the user's own AI agent
        topology_host.py  Per-session undo/redo history + revision
        units.py       Workspace unit (template) library
    tests/
  frontend/            React 19 + Vite app
    src/
      api/             Generated OpenAPI types (generated.ts) + fetch client (client.ts)
      app/             useAppController.ts (top-level wiring), node editor tabs, toolbar
      components/      Netlab-specific components (FileEditorTabPanel, dialogs…)
      hooks/           useAppData, useTabManager, useExplorerController, …
      host/            createHost.ts — wires FastAPI backend to clab-ui's host interface
      panels/          Side panels (Plugins, UnitsDock, Groups, Workers, …)
      App.tsx          Root — composes the controller and renders clab-ui (~200 lines)
  plugins/monitoring/  netlab monitoring plugin (see gotchas)
  desktop/             Electron shell
  packaging/           install.sh, docker/, nix/
  scripts/             build-wheel, release, smoke-test; install.sh is a stub for the old curl URL
```

`@containerlab/clab-ui` itself is an npm dependency (published on the public npm registry, pinned in `frontend/package.json`), not source in this repo. It provides the ReactFlow canvas, graph/canvas stores, `topologyHostSync`, `createApiClabUiHost`/`createExplorerController`, and the explorer tree/action registry — consumed via imports from `@containerlab/clab-ui` (and its declared sub-entries like `@containerlab/clab-ui/host`).

---

## Architecture

### The two-layer model

**clab-ui** is a generic topology canvas library originally built for the Containerlab VS Code extension, consumed here as a published npm package (`@containerlab/clab-ui`). The netlab-ui treats it as an opaque dependency and extends it only through its public prop surface — never by patching its source, since there is none checked into this repo.

**The backend** implements the `ClabUiHost` contract (`/api/topology/sessions`, `/api/topology/snapshot`, `/api/topology/command`) that clab-ui expects. It translates between netlab topology files and the graph JSON format clab-ui renders.

### Data flow (open a lab)

1. `App.tsx` → `host.createSession(yamlPath)` → `POST /api/topology/sessions`
2. Backend runs `netlab create -o clab` (cached by YAML hash), merges saved positions from `*.netlab-ui.json`, returns a `TopologySnapshot`.
3. `refreshTopologySnapshot()` → `applySnapshotToStores()` (from `@containerlab/clab-ui`) → pushes nodes+edges into its graph store (Zustand). If no saved positions: runs a force layout then persists positions via `savePositions` command.
4. clab-ui's `ReactFlowCanvas` renders the canvas from the graph store.

### Node positions (sidecar pattern)

The netlab YAML stays coordinate-free. Positions live in `<topology>.netlab-ui.json` alongside the YAML. The backend merges them into the snapshot on every read; the frontend writes them back via the `savePositions` topology command whenever nodes move.

### Explorer tree

`createExplorerController` (from `@containerlab/clab-ui`) builds a snapshot-based tree. `App.tsx` passes a `buildProviders` function that returns `runningProvider` (from SSE status) and `fileProvider` (from `GET /api/lab/files`). Each snapshot rebuilds `actionBindings` — a map from opaque `actionRef` strings to `{ commandId, args }`. The tree is rendered in clab-ui's webview; clicking invokes `executeAction` in `App.tsx`.

### Monaco editor (two-instance trap)

`@containerlab/clab-ui/monaco/core` exports are **pre-built dist** and register Monaco contributions on load. If anything in `frontend/src/` also imports from `@containerlab/clab-ui/monaco/core`, Monaco contributions register twice → crash. Always import `monaco-editor` directly from `frontend/src/` code.

### Known gotchas (fixed, but watch for regressions)

- **`ruamel.yaml` `YAML()` instances are stateful — never share one across load calls for unrelated documents.** `services/model/serialize.py` used one module-level `_yaml = YAML()` for every load *and* dump. Loading a single file that carried a `%YAML 1.1` directive (e.g. a cloned netlab-examples topology) set `_yaml.version` as a side effect, and every later `dump()` — for *any* unrelated topology — kept stamping `%YAML 1.1` onto files that never had it. Fixed by resetting `_yaml.version = None` right after every `.load()` in `from_yaml()`. If new round-trip `YAML()` singletons get added, make them per-call (like `_helpers.py`/`images.py` already do) or reset state after load.
- **Editing a canvas while the lab is deployed can look like edits "revert" after ~2-3s** if the background clab-projection cache warmer is allowed to use `netlab inspect` (the running instance) instead of the just-edited model. `app/contract/snapshot.py::_schedule_transform` now checks for `netlab.lock` and skips the `netlab create`/`inspect` transform entirely while locked, keeping the model-derived (edit-accurate) projection cached instead. Don't let that background warmer silently prefer "deployed" state over "just edited but not yet redeployed" state again.

- **clab-ui's node editor only loads and saves containerlab fields** — except the opaque `extraData.hostFields` bag added by our patch 003. The snapshot fills it with the node's netlab attributes, clab-ui loads/dirty-checks/saves it with `editNode`, and `components/node-editor/NetlabAttrsTab.tsx` (`withNetlabAttrs`) maps the netlab tabs' flat fields onto it. Any new netlab editor tab must be wrapped the same way (see `app/netlabNodeEditorTabs.ts`). `_edit_node` never pins netlab's default image (clab-ui always sends the resolved one).
- **clab-ui's node `data.role` is the icon, not netlab's `role`.** `snapshot.py` derives it (netlab role → device → device name); netlab's declared role lives in `extraData.netlabAttrs`. Never let the attrs merge overwrite `data.role` again.
- **Running-lab matching is by topology file, then the file's own directory** (`host/runningMatch.ts`). A directory *prefix* or bare name match marks unrelated labs as running. netlab allows one lab per directory — new labs are created as `<workspace>/<name>/topology.yml`.
- **`host.createSession` does not make a session active.** Explorer actions on a lab that isn't the open tab get their own background session (`getOrCreateSession` in `useTabManager`); only `activateSession` changes what canvas callbacks target. Resolving an action through "the current session" ran Deploy/Destroy on the wrong lab before.
- **The YAML serializer merges into the loaded document** (`serialize.to_yaml` + `Topology.source`) so comments and flow style survive UI edits. Rebuilding the document from the model dropped users' comments.
- **`netlab exec` and `netlab connect --show` always exit 0.** `app/lab/broadcast.py` gets a real status for shell commands on containers from an exit-code trailer, and flags CLI error replies (`% Unknown command`) as failures. netlab joins the words after the node name and hands them to `bash -c`, so pass commands as whitespace-split words: `shlex` would strip the quotes, and an extra `sh -c` gets its `$?` expanded by the outer shell.
- **clab-ui keeps only the traffic-rate keys of interface stats** (`EDGE_STATS_KEYS`). Anything else the runtime sample carries (error/drop counters, netem state) reaches our own UI through `host/runtimeStore.ts`, which the controller's runtime poll publishes to. Don't add a second poll.
- **Dialogs and overlays opened from the canvas or explorer use small module stores** (`host/captureStore.ts`, `configsDialogStore.ts`, `copyLabStore.ts`, `canvasSpotlight.ts`), mounted once in `components/dialogs/LabToolDialogs.tsx` / `components/app/CanvasLabOverlays.tsx`. This avoids threading props through `App.tsx`; follow the same pattern for new ones.
- **The VS Code sidebar is a second copy of the app in explorer-only mode** (`?vscodeView=explorer`, `components/app/VscodeExplorerView.tsx`). Its explorer callbacks are forwarded through the extension to the canvas panel (`host/vscodeExplorerBridge.ts`), and session ids are swapped for the lab so the canvas opens its own session. A new explorer callback must take plain, serializable arguments; one that has to run in the sidebar itself goes in `LOCAL_CALLBACKS`. Each lab has its own VS Code tab (`?lab=`): in VS Code, `useTabManager` hands other labs and files to the extension (`host/vscodeTabs.ts`) instead of opening them in the page, and the extension sends a forwarded action to the tab of the lab in its arguments (`vscode/src/helpers/routing.ts`).
- **Every VS Code page has its own host name** (`p<hash>.localhost`, `vscode/src/helpers/pages.ts`). Chromium allows six connections per host and each page holds about three event streams, so on one shared host the sidebar plus one lab left nothing for the next tab: it never loaded. An address that leaves VS Code goes through `sharedHost`; `mcp_base_url` does the same on the backend.
- **A VS Code webview blocks popups and links silently, and its local storage is new on every start.** `frontend/src/host/vscodeWindow.ts` (imported first in `main.tsx`) sends `window.open`, links and preferences to the extension. Terminals (`useSessionDock.openTab`) and Grafana (`openWebTab`) go there too. A page names a node or an agent, never a command: the extension gets the command from `POST /api/shell/spec`. Anything new that needs a popup has to go through this module.
- **`?vscode` in the address does not prove the page is in VS Code**: any website can frame the app with it. Messages to and from the extension go through `postToVscode` / `isFromVscode` (`host/vscodeWindow.ts`), which check the framing page's origin. Never `postMessage(…, "*")`.
- **The lab list must not parse topologies.** `commands.lab_name` reads the `name:` line only: parsing every file took ~10 s for 160 labs, on every file change. `common.topology_candidates` decides what is a lab by its keys, because a VS Code workspace is any project folder full of other YAML.
- **Never `copy.deepcopy` a ruamel document.** Its list copy copies the list's comments once per item: 5 s for a 500-node lab. `Topology.source` is the YAML text, parsed again only by `to_yaml`.
- **A poll reads the topology with `commands.read_topology`** (cached until the file changes, parsed off the event loop), never `load_topology`: that takes about a second for 500 nodes. Its result is shared, so anything that edits the topology must use `load_topology`.
- **The snapshot poll while `netlab create` runs is only a safety net** for a lost `transform` event, so it is slow: each poll loads and redraws the whole lab.
- **Hidden pages do not poll the runtime** (`host/pageVisible.ts`): each sample execs into every container of the lab. The same exec reads the container's CPU and memory from its cgroup; don't add a `docker stats` loop.
- **Lab guides are clab-ui's Guide tab** (`docs/lab-guides.md`): the backend puts `<topology>.guide.md` into the snapshot (`services/guide.py`), and `frontend/src/guide/` gives clab-ui netlab's file name, template and the ```` ```check ```` block through `topoViewer.labGuide` (patch 004). Every right-panel tab has to be known to `useRightPanelTabMemory`, or it snaps back when clicked.
- **`clab-viewer/` in the build is served as is** (`clabViewerFiles` in `vite.config.ts`): the viewer finds its files relative to its own address, so never import it into the bundle. `embed/buildEmbed.ts` builds what is exported from an allowlist, because readers of a page must not get the topology's credentials.
- **Explorer action ids choose their clab-ui menu group by substring** (`ACTION_GROUP_RULES`: `.graph.`, `copy`, `inspect`, `shell`, `addtoworkspace`, …). An id matching nothing lands in "Other".
- **netlab's transformed topology stores `validate:` as a list** of tests with a `name` key, not the YAML's mapping. The same goes for other normalized blocks: read both forms.
- **netlab's short group form (`core: [r1, r2]`) is a member list**, and `Group.short_form` keeps it that way on save.
- **Providers are per node** (`node.provider`, else the lab's; netlab reports unmanaged devices as `unmanaged`). A lab with any non-clab node gets its canvas from `services/netlab/projection.py` (source `"transform"`), because `clab.yml` lists containers only. Gate runtime actions on the node's provider in the backend (`lifecycle._require_clab_node` / `_provider_limit`) with a message the user can act on, and keep `frontend/src/netlabProviders.ts` (the support table) and the README table in step.
- **libvirt NICs map to netlab interfaces by order** (`services/netlab/libvirt.py`): `virsh domiflist` lists the management NIC first, then one NIC per non-virtual, non-loopback interface. p2p links are UDP tunnels (no host tap, target `-`); only LAN links have a `vnetN` tap. Tap counters are the host's view, so rx/tx are swapped. No KVM in CI: test with the fake `virsh` in `tests/test_libvirt.py`.
- **netlab's Ansible playbooks find the lab through `$PWD`**, not the process cwd (`lookup('env','PWD')` in collect-configs, initial-config: node_files). `runner._child_env(cwd)` sets `PWD`. Any new way of spawning netlab must do the same, or configs land in the backend's own directory.
- **Things netlab only knows from the deployed snapshot run in netlab's own Python** (`services/netlab/_tools_bridge.py`, the catalog script in `services/netlab/setup.py`, run with `location.target_python()`), never imported into the backend. `netlab test` exits 0 even when the test failed, and waits for RETURN before cleaning up: `setup.stream` answers the prompt, checks the output for failure, and tears the test lab down in a shielded task.

- **Lab monitoring is a netlab plugin in `plugins/monitoring/plugin/monitoring`, not netlab or backend code.** It must keep working from the plain netlab CLI (`plugin: [ monitoring ]`); the backend only links it into `~/.netlab`, edits `plugin:` and reads `<lab>/monitoring/stack.json` + `plan.json`. The collector (`collector/nlmon`) is stdlib-only Python run on the stock `python:alpine` image — don't add dependencies. Metrics use netlab names (`node`, `ifname`, `link`, `peer_node`) and `netlab_*` metric names only; a new vendor is a profile in `defaults.yml` (plus a gNMI/SNMP mapping), never a vendor branch in code. Test with `python -m pytest monitoring/tests` (netlab's Python).
- **`<lab>/monitoring/data` is written continuously while a lab is monitored.** The workspace watcher (`services/events.py::_workspace_filter`) skips it; keep it that way or the UI drowns in `files` events.
- **Calls to lab-host services (metrics store, Grafana) bypass HTTP proxies** (`services/monitoring._DIRECT`): urllib doesn't understand CIDR `NO_PROXY` entries, and lab addresses are never behind a proxy.
- **In a container, netlab runs on the host** (`location.on_host`): netlab, its Python and containerlab are spawned through `location.spawn_args` (nsenter, as the host user; `services/host.py`), netlab's files are read through `host.host_file` (`/proc/1/root`), and scratch paths handed to netlab come from `location.mkdtemp`/`mkstemp`/`temporary_directory` (a host /tmp folder bind-mounted at the same path). A new spawn of netlab or its Python, or a temp path netlab must see, has to go through these, or it works natively and breaks in the container. Root-owned files in workspaces are handed to the user by the watcher (`events.py`, `host.claim`), except containerlab's `clab-*/`.
- **Edgeshark is installed with netlab's own `edgeshark` tool** through `_tools_bridge.py host up edgeshark --bind <UI address>`; the bridge only scopes netlab's unaddressed `--publish` ports to the UI's bind address. Don't reintroduce a separately downloaded compose file.

## Key rules

### clab-ui stays generic

Never put netlab text, branding, or logic into clab-ui — it's a third-party dependency, not code we own. Use a generic prop/callback it exposes and implement the netlab side in `frontend/src/`.

### Installing / upgrading clab-ui

`@containerlab/clab-ui` is published on the public npm registry (source: the [srl-labs/containerlab-app](https://github.com/srl-labs/containerlab-app) monorepo), pinned in `frontend/package.json`. No auth is needed to install. To upgrade, bump the version, port the sequenced patches in `frontend/patches/` (`@containerlab+clab-ui+<version>+NNN+<name>.patch`: 001 initial fixes, 002 lifecycle-modal lab name + actions, 003 node-editor `hostFields`, 004 link down/up menu item), and run `npm install` — there's no build step on our side. Keep each patch generic (no netlab text) and small; add new ones with `npx patch-package @containerlab/clab-ui --append <name>`. After changing a patch, restart Vite with `--force` (its dependency pre-bundle cache keeps the old code).

### Public API only

Import from `@containerlab/clab-ui` (the package root or its declared sub-entries like `@containerlab/clab-ui/host`). Never use `@containerlab/clab-ui/src/...` or `@containerlab/clab-ui/dist/...` deep paths.

### Screenshots and videos are generated

`docs/showcase/` drives the real app with Playwright and produces the README gallery, per-feature stills (light and dark), clips and one shareable video (`docs/showcase/run.sh`). A new user-facing feature gets a file in `docs/showcase/features/` (see its README); after UI changes, rerun `run.sh` (or `--only <feature>`) rather than hand-editing images. Commit the gallery screenshots and animated WebP previews. MP4s, intro/outro renders, recording manifests, caption timings, `.work/` and `.cache/` stay local and are ignored. Publish videos with their manifest and timings as release assets or external artifacts; do not add repository links to ignored videos.

### API types are generated

`frontend/src/api/generated.ts` is auto-generated from the backend's OpenAPI schema. Never hand-edit it. After changing a Pydantic response model, run `npm run gen:api` (backend must be running) then `npm run typecheck`.

### Backend endpoints need response models

Every FastAPI route must declare `response_model=`. This is what feeds `openapi.json` and keeps generated TypeScript types complete.

### Grep before implementing

Before writing a new hook, util, or component, check whether `@containerlab/clab-ui` already ships it (toasts, panels, dialogs, stores, and many utilities). Duplicating them creates divergence.

```bash
grep -r "YourConcept" frontend/node_modules/@containerlab/clab-ui --include="*.d.ts" -l
```

---

## App.tsx anatomy

`App.tsx` is a thin root (~200 lines); wiring lives in `app/useAppController.ts`
(~900 lines — extract into `hooks/` rather than growing it) and the hooks
and panels. Where things live now:

- **`App.tsx`** / **`app/useAppController.ts`** — compose the hooks below, renders clab-ui's `<App>` with all
  extension props, and portals netlab panels (tabs bar, file editor, UnitsDock,
  Shell dialog) into clab-ui's containers. Monaco (`FileEditorTabPanel`) and
  xterm (`Shell`) are `React.lazy` — keep them out of eager import graphs.
- **`hooks/useAppData.ts`** — startup health check, theme, lab files +
  workspaces state, SSE status subscription, backend push-event subscription
  (with a slow polling fallback).
- **`hooks/useTabManager.ts`** — open lab/file tabs, activation, persistence.
- **`hooks/useLabLifecycle.ts`** — deploy/destroy/validate handlers.
- **`hooks/useExplorerController.ts`** — `createExplorerController` wiring:
  `buildProviders` / `executeAction` / snapshot options.
- **`hooks/useRuntimePolling.ts`** (live state and traffic), **`useTransformTracking.ts`**
  (a `netlab create` in the background), **`useTabRestore.ts`** (tabs at startup),
  **`useAssistantService.ts`** (AI agent service), **`app/useQuickActions.ts`** (palette
  commands), **`app/labActions.ts`** (graph, fcli, exports and other one-off actions).
- **`lifecycle/`** — shared types (`StartupState`, `WorkspaceEntry`) and
  persistence helpers.
- **Dialogs** — `components/dialogs/` (`NewLabDialog`,
  `CloneRepoDialog`, …).
