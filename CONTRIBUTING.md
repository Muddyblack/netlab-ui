# Contributing to netlab-ui

Bug reports, ideas and pull requests are welcome. This page covers the dev setup and the few workflows that aren't obvious from the code. For how the pieces fit together, see [docs/architecture.md](docs/architecture.md); for conventions per directory, see [AGENTS.md](AGENTS.md), [backend/AGENTS.md](backend/AGENTS.md) and [frontend/AGENTS.md](frontend/AGENTS.md).

## Dev setup

### Venv + npm (the normal path)

**1. Backend:**

```bash
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"
# pip install -e ".[netlab]"           # if you don't already have netlab + ansible installed locally
uvicorn netlab_ui.app.main:app --reload --reload-exclude 'tests/*' --timeout-graceful-shutdown 2
```

The backend doesn't bundle netlab or Ansible. Use **Settings → Environment** to select an existing `netlab` executable, or set `NETLAB_BIN=/path/to/netlab`. A pipx or separate virtualenv installation works: the backend uses that executable's Python environment for `netsim` metadata and prepends its `bin/` directory when netlab launches child tools.

**2. Frontend:**

```bash
cd frontend
npm install                              # also applies the clab-ui patches (see below)
npm run dev                              # http://localhost:5173
```

### Nix (flake)

The included `flake.nix` gives you a dev shell with Python 3.12, Node 24 and the `networklab` package.

```bash
nix run            # backend (:8000) + frontend (:5173); Ctrl-C stops both
nix run .#backend  # only the backend
nix run .#frontend # only the frontend
nix run .#test     # pytest
nix develop        # the dev shell (or `direnv allow`)
```

The first run executes `npm install` for the frontend.

### One command for everything

`make help` lists the root targets (`make dev`, `make test`, `make lint`, `make build`, `make wheel`). They only call each package's own tooling, the same commands CI runs.

## Repo layout

| Path | What |
| --- | --- |
| `backend/`, `frontend/`, `desktop/` | The product: FastAPI service, React UI, Electron shell |
| `plugins/monitoring/` | The optional netlab `monitoring` plugin, self-contained (own ruff config and tests) so it can be split out |
| `packaging/` | Distribution: `docker/` (Dockerfile, dev compose), `nix/` (NixOS module), `install.sh`. `flake.nix` and `docker-compose.yml` stay at the root where Nix and `docker compose up` expect them |
| `scripts/` | Dev and release helpers (`tag.sh`, `build-wheel.sh`, `smoke-test.sh`, `release-notes.sh`) |
| `docs/` | All long-form docs, screenshots (`images/`, `monitoring/`), sample labs (`examples/`) and the showcase generator. `labs/` is the git-ignored default workspace |

## Local commit checks

Install the lightweight hooks once per clone:

```bash
pipx install pre-commit==4.3.0   # or install it in a separate Python virtualenv
pre-commit install
```

The first run downloads isolated hook dependencies, including Go for Gitleaks
when needed. Commits check staged changes for secrets, private keys, conflict
markers, YAML/JSON syntax and trailing whitespace. Whitespace fixes leave files
unstaged for review; stage the fixes and retry. Markdown hard breaks, SVG artwork
and third-party patch whitespace are preserved.

CI runs the same file checks on PR changes, scans every PR commit for secrets,
and keeps the existing backend lint/tests and frontend lint/build jobs. Manual
CI runs check all files and scan the full history. Hooks can be bypassed locally;
configure the CI jobs as required checks in GitHub branch protection to enforce
them before merging. Showcase capture stays manual.

## Before you open a pull request

CI runs these; run them locally first:

```bash
cd backend && ruff check && ruff format --check && pytest
cd frontend && npm run lint && npm test && npm run build     # build = tsc --noEmit + vite build
```

## API types

Response shapes are defined once in Python, and the frontend's TypeScript types are generated from them.

- **Source of truth:** every API response is a Pydantic model (in `backend/netlab_ui/app/contract/responses/`, `backend/app/assistant/responses.py`, …), attached to its endpoint via `response_model=`.
- **Generated types:** `frontend/src/api/generated.ts`, produced with [`openapi-typescript`](https://github.com/openapi-ts/openapi-typescript). Don't edit it by hand.
- **Consumer:** `frontend/src/api/client.ts` uses those generated types (`Schemas["CommandResult"]`, …).

After changing a response shape:

```bash
# backend running (so /openapi.json is reachable), then:
cd frontend
npm run gen:api          # http://localhost:8000/openapi.json -> src/api/generated.ts
npm run typecheck        # fails where the frontend no longer matches
```

For another backend: `OPENAPI_URL=http://my-host:9000/openapi.json npm run gen:api`.

## clab-ui patches

`@containerlab/clab-ui` is pinned to an exact version and patched with [`patch-package`](https://github.com/ds300/patch-package) on `npm install`. The patches in `frontend/patches/` are numbered and applied in order; [docs/architecture.md](docs/architecture.md#about-containerlabclab-ui) lists what each one does.

- **Adding a change:** edit the file under `frontend/node_modules/@containerlab/clab-ui/dist/`, then `npx patch-package @containerlab/clab-ui --append "short-name"`. That creates the next numbered patch.
- **Keep patches small and generic:** a hook or field the host fills in, not netlab logic. The behaviour belongs in netlab-ui's own code.
- **Bumping clab-ui:** the patches edit built files with hashed names, so a new version usually breaks them. Bump deliberately, reinstall, redo the patches that fail, and test.

## Showcase (screenshots and videos)

The gallery in the README and [docs/showcase/GALLERY.md](docs/showcase/GALLERY.md) is generated from the running app. After UI changes, regenerate it with `docs/showcase/run.sh`; see [docs/showcase/README.md](docs/showcase/README.md) for options and how to add a feature.

## Releases

**Backend, UI, PyPI package and container image:** run `scripts/tag.sh`. It asks for a patch, minor or major bump, changes the `version` in `backend/pyproject.toml` on a `release/vX.Y.Z` branch and opens a PR (needs the GitHub CLI). Nothing is tagged from your machine. A PR that changes the version is labelled `new-release` and gets a comment saying so (`pr-release-flag.yml`). `--beta` makes a pre-release: it publishes to PyPI as a pre-release and skips `:latest`.

Merging that PR into `main` is the release (`.github/workflows/release.yml`):

1. The full CI suite runs on the release commit.
2. The wheel is built and installed into a clean venv, and the image is built and run (`_wheel.yml`, `_image.yml`, `scripts/smoke-test.sh`). Each must answer on `/api/health` and serve the bundled UI.
3. Only then is the tested wheel uploaded to PyPI and the tested image tagged `:<ver>` and `:latest` (by digest, no rebuild).
4. Last, the tag and GitHub release are created, with the wheel, sdist, a `docker-compose.yml` pinned to the version, `SHA256SUMS` and notes grouped by commit type (`scripts/release-notes.sh`). Write commit subjects as `feat:` / `fix:` for them to read well, and mark breaking changes with `feat!:` or a `BREAKING CHANGE:` line in the body: those are listed first as upgrade notes.

If a run fails part way, use **Re-run failed jobs**, not a new run: that reuses the wheel and image already built. A fresh run rebuilds, and the rebuild can differ from a file already on PyPI (the run warns when that happens).

PyPI needs a trusted publisher for this repo and `release.yml` (environment `pypi`) set up once on pypi.org.

**Desktop app:** versioned separately in `desktop/package.json`; push a `desktop-v*` tag, see [docs/desktop.md](docs/desktop.md).
