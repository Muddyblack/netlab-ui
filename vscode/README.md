# netlab-ui for VS Code

Open the netlab topology editor in a VS Code tab. The extension runs the
Python package on the machine that holds your workspace.

## Quick start

1. Install **netlab-ui** (`Muddyblack.netlab-ui`) from the VS Code Marketplace (or install a VSIX via **Extensions → … → Install from VSIX…**).
2. Open a trusted folder in desktop VS Code 1.102 or later and run **Open netlab-ui** from
   the Command Palette. If the launcher is missing, the extension offers to
   run `pipx install netlab-ui`. You can also set `netlab-ui.executable` to an
   absolute path in your user or remote settings.
3. Choose a lab under **Undeployed Labs** or **Running Labs**. To limit discovery
   to one folder, right-click the folder or a YAML file inside it and choose
   **Open netlab-ui**. Select the topology in the embedded explorer.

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
With a folder open, changes to the workspace list last for that panel only.
Without a folder, the normal netlab-ui workspace configuration applies.
Save edits before closing the panel. Closing it stops its server and leaves
deployed labs running. Browser preferences and unsaved buffers may not carry
over to the next server port.

## Use VS Code Chat

Open a lab and click the speech bubbles in the editor title bar or run
**netlab-ui: Open VS Code Chat**. Chat opens in its usual VS Code location.
Use a Chat model and agent that support MCP tools. Sign in if prompted.

The extension registers each open panel's MCP server with VS Code. Find it
under **MCP: List Servers** by folder name and port. Allow the server and its
tools when prompted. The extension supplies credentials when VS Code connects
and removes the registration when the tab closes. No workspace MCP file is needed.

Try asking "Use the netlab tools to list the open labs. In sample, propose a
link between r1 and r3." Open **AI agents** in the canvas to review the YAML
diff and apply or reject the proposal. Ask for a proposal explicitly. Chat
agents with file editing tools can also edit YAML directly.

![VS Code Chat beside a pending MCP proposal on the sample topology](https://raw.githubusercontent.com/Muddyblack/netlab-ui/main/vscode/images/chat.png)

The screenshot shows a scripted MCP proposal. The **Open VS Code Chat**
button inside the canvas and **Use another agent** section require a Python
package built with this frontend. With netlab-ui 0.0.4, use the editor title
button. The extension registers MCP tools for VS Code Chat. Other extensions
with their own chat panels may require separate [agent setup](https://github.com/Muddyblack/netlab-ui/blob/main/docs/ai-agents.md).

## Development

From this directory, run `npm test` with Node.js 22 or later. Run
`npm run package` to build the VSIX, or `code --extensionDevelopmentPath="$PWD" /path/to/labs`
to try the source in a development window.
