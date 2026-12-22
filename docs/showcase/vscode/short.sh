#!/usr/bin/env bash
# Record and render the "netlab-ui in VS Code" Short.
#
#   docs/showcase/vscode/short.sh                 record VS Code, then render
#   docs/showcase/vscode/short.sh --edit          render the last recording again
#   docs/showcase/vscode/short.sh --music a.mp3   other background music
#   docs/showcase/vscode/short.sh --silent        no music (--no-voice: no voice-over)
#
# Builds the current UI and extension, and runs them in the VS Code on PATH
# (or $VSCODE_BIN) with an empty profile, so your own settings, extensions and
# labs stay out of the picture. See "The VS Code Short" in ../README.md.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
showcase="$(dirname "$here")"
repo="$(cd "$showcase/../.." && pwd)"
work="$showcase/.work/vscode"
output="$showcase/media/shorts/vscode"
mkdir -p "$work/home"

if [[ ! -d "$showcase/node_modules/playwright-core" ]]; then
  echo "· installing playwright-core (once, no browser download)"
  (cd "$showcase" && npm install --silent --no-audit --no-fund >/dev/null)
fi
if [[ " $* " == *" --edit "* ]]; then
  exec node "$here/short.mjs" --work "$work" --output "$output" "$@"
fi

[[ -d "$repo/backend/.venv/bin" ]] && export PATH="$repo/backend/.venv/bin:$PATH"
code="$(command -v "${VSCODE_BIN:-code}" || true)"
netlab_ui="$(command -v netlab-ui || true)"
[[ -n "$code" ]] || { echo "VS Code is required: put 'code' on PATH or set VSCODE_BIN" >&2; exit 1; }
[[ -n "$netlab_ui" ]] || { echo "no netlab-ui command: create backend/.venv (see CONTRIBUTING.md)" >&2; exit 1; }
for tool in Xvfb netlab containerlab docker; do
  command -v "$tool" >/dev/null || { echo "$tool is required" >&2; exit 1; }
done
docker info >/dev/null 2>&1 || { echo "Docker isn't running, or you can't access it" >&2; exit 1; }

# netlab deploys through sudo; keep the login fresh for the whole recording.
if [[ $EUID -ne 0 ]]; then
  sudo -v
  (while sleep 60; do sudo -n true 2>/dev/null || exit; done) &
  sudo_keepalive=$!
fi

lab="$work/labs/fabric"
down() {
  if [[ -f "$lab/netlab.lock" ]]; then
    echo "· netlab down fabric"
    (cd "$lab" && HOME="$work/home" netlab down --cleanup >/dev/null 2>&1) || echo "  netlab down failed for $lab" >&2
  fi
}
cleanup() {
  down
  [[ -z "${sudo_keepalive:-}" ]] || kill "$sudo_keepalive" 2>/dev/null || true
}
trap cleanup EXIT

down # left by an interrupted run
[[ ! -f "$lab/netlab.lock" ]] || exit 1
rm -rf "$work/labs"
# A failed deployment can leave a registry entry without a netlab.lock.
rm -f "$work/home/.netlab/status.yaml" "$work/home/.netlab/status.yaml.lock"
cp -R "$here/labs" "$work/labs"

echo "· building the UI and the extension"
[[ -d "$repo/frontend/node_modules" ]] || (cd "$repo/frontend" && npm ci --no-audit --no-fund --silent)
[[ -d "$repo/vscode/node_modules" ]] || (cd "$repo/vscode" && npm ci --no-audit --no-fund --silent)
(cd "$repo/frontend" && npm run -s build >"$work/build.log" 2>&1) || { tail -20 "$work/build.log" >&2; exit 1; }
(cd "$repo/vscode" && npx --yes @vscode/vsce@3.6.2 package --no-dependencies -o "$work/netlab-ui.vsix" >"$work/build.log" 2>&1) \
  || { tail -20 "$work/build.log" >&2; exit 1; }

export ANSIBLE_COLLECTIONS_PATH="${ANSIBLE_COLLECTIONS_PATH:-$HOME/.ansible/collections:/usr/share/ansible/collections}"
export NETLAB_APP_KEEP_SESSION=1 FRONTEND_DIST_DIR="$repo/frontend/dist"
HOME="$work/home" node "$here/short.mjs" --work "$work" --output "$output" \
  --code "$code" --vsix "$work/netlab-ui.vsix" --executable "$netlab_ui" "$@"
