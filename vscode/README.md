# netlab-ui for VS Code

Open the netlab topology editor in a VS Code tab. The extension runs the
Python package on the machine that holds your workspace.

## Quick start

1. Install **netlab-ui** (`Muddyblack.netlab-ui`) from the VS Code Marketplace (or install a VSIX via **Extensions → … → Install from VSIX…**).
2. Open a trusted folder in desktop VS Code 1.102 or later and run **Open netlab-ui** from
   the Command Palette. If the launcher is missing, the extension offers to
   run `pipx install netlab-ui`. You can also set `netlab-ui.executable` to an
   absolute path in your user or remote settings.
3. Choose a lab in the **netlab-ui** sidebar. Like the containerlab extension, the
   sidebar is clab-ui's explorer (running and undeployed labs, files, help), and
   each lab opens in its own editor tab; actions you pick for a lab run in its
   tab, and files open in VS Code's editor. The activity bar icon shows how many
   labs are running. On a topology file's editor tab, the graph button opens
   the lab and the run menu (▷) deploys, restarts, destroys, configures,
   validates or collects it, as in the containerlab extension. The same actions
   are in the right-click menus of the tab and of the file in the Explorer, and
   on Ctrl+Alt+D (deploy), R (restart), K (destroy) and G (graph). Right-click a YAML file and choose **Open netlab-ui** to open
   that lab, or a folder for netlab-ui's start page limited to it.
   **Labs Overview** in the sidebar's title bar shows every lab as a card, with a
   drawing of its topology and, while it runs, its CPU and memory.

<table>
<tr>
<td width="50%" valign="top">
<img src="https://raw.githubusercontent.com/Muddyblack/netlab-ui/main/vscode/images/launch.png" alt="Open netlab-ui from the Command Palette" />
<p><b>Launch from Command Palette</b><br />Run <b>Open netlab-ui</b> inside any trusted workspace folder.</p>
</td>
<td width="50%" valign="top">
<img src="https://raw.githubusercontent.com/Muddyblack/netlab-ui/main/vscode/images/menu.png" alt="Explorer menu on topology.yml" />
<p><b>Open from Explorer</b><br />Right-click a folder or YAML topology and choose <b>Open netlab-ui</b>.</p>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="https://raw.githubusercontent.com/Muddyblack/netlab-ui/main/vscode/images/topology.png" alt="Sample topology in the VS Code editor" />
<p><b>Visual topology editor</b><br />Edit, deploy, and inspect netlab topologies right in a VS Code tab.</p>
</td>
<td width="50%" valign="top">
<img src="https://raw.githubusercontent.com/Muddyblack/netlab-ui/main/vscode/images/chat.png" alt="VS Code Chat beside a pending MCP proposal on the sample topology" />
<p><b>AI agents over MCP</b><br />Use VS Code Chat to propose topology edits and review the YAML diff.</p>
</td>
</tr>
</table>

The extension uses the UI bundled with the Python package. Run
`pipx upgrade netlab-ui` to update it. Deployment still requires netlab and
the lab's provider tools. Check **Settings → Environment → Host Setup** in
netlab-ui. With Remote SSH, install these tools and the extension on the
remote host. VS Code handles port forwarding.

Each distinct folder selection gets a loopback server and a temporary token.
With a folder open, changes to the workspace list last until the window closes.
Without a folder, the normal netlab-ui workspace configuration applies.
The server runs until the window closes; deployed labs keep running. Lab tabs
reopen after a window reload, and the extension keeps netlab-ui's preferences.

## Terminals, dashboards and links

Inside VS Code, netlab-ui uses what VS Code has:

- **Node shells, AI agents and plain terminals** open in VS Code's own terminal,
  in the lab's folder. Agents (Claude Code, Codex, Copilot, …) start already
  connected to the lab, as in the web app. Node logs stay in the lab's tab.
- **Grafana dashboards** open in a VS Code tab. The button in its tab bar opens
  the page in your browser; **Settings → General → Open Dashboards In** makes
  that the default.
- **Links** open in your browser, and generated graphs in VS Code's image viewer.

## Use VS Code Chat

Open a lab and click **Open VS Code Chat** in the canvas's AI agents panel, or
run **netlab-ui: Open VS Code Chat**. Chat opens in its usual VS Code location.
Use a Chat model and agent that support MCP tools. Sign in if prompted.

The extension registers each open panel's MCP server with VS Code. Find it
under **MCP: List Servers** by folder name and port. Allow the server and its
tools when prompted. The extension supplies credentials when VS Code connects
and removes the registration when the tab closes. No workspace MCP file is needed.

Try asking "Use the netlab tools to list the open labs. In sample, propose a
link between r1 and r3." Open **AI agents** in the canvas to review the YAML
diff and apply or reject the proposal. Ask for a proposal explicitly. Chat
agents with file editing tools can also edit YAML directly.

### Claude Code and Codex panels

With the Claude Code or Codex extension installed, netlab-ui asks once whether
to connect their panels to your labs. It then adds a `netlab-ui` MCP server to
their settings when it starts (for Claude Code only in this workspace) and
removes it when VS Code closes. Start a new conversation to use it. The setting
`netlab-ui.connectAgentPanels` (`ask`, `on`, `off`) changes your answer. Codex
has one configuration for all windows: the window opened last is connected.

![VS Code Chat beside a pending MCP proposal on the sample topology](https://raw.githubusercontent.com/Muddyblack/netlab-ui/main/vscode/images/chat.png)

The screenshot shows a scripted MCP proposal. The **Open VS Code Chat**
button inside the canvas and **Use another agent** section require a Python
package built with this frontend. With netlab-ui 0.0.4, run the command from
the Command Palette. The extension registers MCP tools for VS Code Chat. Other extensions
with their own chat panels may require separate [agent setup](https://github.com/Muddyblack/netlab-ui/blob/main/docs/ai-agents.md).

## Development

The extension is TypeScript, laid out like the
[containerlab extension](https://github.com/srl-labs/containerlab-app/tree/main/apps/vscode-containerlab):

```
src/
  extension.ts   activate(): wires the services, views and commands
  globals.ts     shared state set once in activate()
  commands/      one file per command group
  services/      netlab-ui server process, launcher/installer, MCP provider
  treeView/      the hidden view whose badge counts running labs
  webviews/      shell.ts (netlab-ui in an iframe), canvas/ (one editor tab per
                 lab, ?lab=…), explorer/ (the sidebar: netlab-ui with
                 ?vscodeView=explorer, whose actions run in the lab's tab)
  helpers/       pure functions (running-lab count, action routing), unit-tested
  types/ utils/  shared types and constants
```

From this directory, with Node.js 24, run `npm ci`, then `npm test` (builds,
then runs the tests) and `npm run typecheck`. `npm run build:watch` rebuilds
`dist/extension.cjs` on change. Run `npm run package` to build the VSIX, or
`npm run build && code --extensionDevelopmentPath="$PWD" /path/to/labs` to try
it in a development window.

The development window starts the `netlab-ui` it finds (for example an older
release installed with pipx or uv). To try it with this checkout's backend and
UI instead, run `npm run build` in `frontend/`, then set this in the
development window's settings:

```json
"netlab-ui.executable": "/path/to/netlab-ui/vscode/scripts/dev-server.sh"
```

The script runs the backend from `backend/` in the repo's Nix dev shell and
serves `frontend/dist`; rebuild the frontend after changing it (or keep
`npx vite build --watch` running) and reload the tab. An older netlab-ui shows
an "update netlab-ui" note in the sidebar, because its UI has no explorer-only
mode.
