#!/usr/bin/env bash
# netlab-ui from this checkout, for trying the extension against local changes.
# In the Extension Development Host, set the setting
#   "netlab-ui.executable": "<repo>/vscode/scripts/dev-server.sh"
# The extension runs it as `<this> serve --host … --port …`, like the real command.
#
# It serves the UI built into frontend/dist: run `npm run build` in frontend/
# first, and again after frontend changes (or keep `npx vite build --watch` running).
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
if [ ! -f "$repo/frontend/dist/index.html" ]; then
  echo "dev-server.sh: no UI build in $repo/frontend/dist; run 'npm run build' in frontend/ first." >&2
  exit 1
fi

export FRONTEND_DIST_DIR="$repo/frontend/dist"
export PYTHONPATH="$repo/backend${PYTHONPATH:+:$PYTHONPATH}"
exec nix develop "$repo" --command python -c 'import sys; from netlab_ui.cli import main; sys.exit(main())' "$@"
