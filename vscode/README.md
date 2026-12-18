# netlab-ui for VS Code

Open the netlab topology editor in a VS Code tab. The extension runs the
Python package on the machine that holds your workspace.

## Quick start

1. Install the VSIX using **Extensions → … → Install from VSIX…**.
2. Open a trusted folder in desktop VS Code and run **Open netlab-ui** from
   the Command Palette. If the launcher is missing, the extension offers to
   run `pipx install netlab-ui`. You can also set `netlab-ui.executable` to an
   absolute path in your user or remote settings.
3. Choose a lab under **Undeployed Labs** or **Running Labs**. To limit discovery
   to one folder, right-click the folder or a YAML file inside it and choose
   **Open netlab-ui**. Select the topology in the embedded explorer.

![Open netlab-ui from the Command Palette](images/launch.png)

![Explorer menu on topology.yml](images/menu.png)

![Sample topology in the VS Code editor](images/topology.png)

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

## Development

From this directory, run `npm test` with Node.js 22 or later. Run
`npm run package` to build the VSIX, or `code --extensionDevelopmentPath="$PWD" /path/to/labs`
to try the source in a development window.
