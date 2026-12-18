# VS Code Chat screenshot

This capture needs a desktop extension host. The browser showcase covers the
same proposal flow in `ai-agents.mjs`.

1. Copy `docs/examples/sample.yml` to an isolated folder as `topology.yml`.
2. Run `npm run build` in `frontend/`. From the repository root, launch a
   development window with the current UI and a fresh profile.

   ```sh
   FRONTEND_DIST_DIR="$PWD/frontend/dist" code --user-data-dir="$(mktemp -d)" \
     --extensionDevelopmentPath="$PWD/vscode" /path/to/isolated-folder
   ```

3. Run **Open netlab-ui**, open **sample**, unlock the canvas and move r2
   above r1 and r3. Hide the VS Code Explorer to make room for the canvas.
4. Open **AI agents → Open VS Code Chat**. Check **MCP: List Servers** for
   the folder's netlab-ui server. Use the Chat sidebar or the scripted MCP
   client from the showcase to call `propose_topology_edit` with these arguments.

   ```json
   {
     "lab": "sample",
     "rationale": "Connect r1 and r3 so traffic has a second path if r2 goes down.",
     "commands": [{ "type": "addLink", "source": "r1", "target": "r3" }]
   }
   ```

5. Wait for the YAML diff and dashed link, then capture the VS Code window
   as `vscode/images/chat.png`. Keep credentials and personal chat history
   out of the capture. Reject the proposal after the screenshot.
