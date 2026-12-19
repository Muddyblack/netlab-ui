const vscode = require('vscode');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const os = require('node:os');
const { randomBytes } = require('node:crypto');
const { createProvider } = require('./mcp');
const { startServer } = require('./server');
const { fetchLabs } = require('./labs');

async function hasCommand(cmd) {
  try {
    await promisify(execFile)(cmd, ['--version'], { timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}

async function launch(folders, signal) {
  const executable = vscode.workspace.getConfiguration('netlab-ui').get('executable');
  try {
    return await startServer(executable, folders, signal);
  } catch (error) {
    if (error.code !== 'ENOENT' || executable !== 'netlab-ui') throw error;
  }

  // pipx and uv tool bin directories are often missing from a desktop or SSH session's PATH.
  const local = path.join(process.env.PIPX_BIN_DIR || path.join(os.homedir(), '.local', 'bin'), executable);
  try {
    return await startServer(local, folders, signal);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const installers = [];
  if (await hasCommand('pipx')) installers.push({ label: 'Install with pipx', name: 'pipx', cmd: 'pipx', args: ['install', 'netlab-ui'] });
  if (await hasCommand('uv')) installers.push({ label: 'Install with uv', name: 'uv', cmd: 'uv', args: ['tool', 'install', 'netlab-ui'] });
  const prompt = installers.length
    ? `netlab-ui was not found. Install it on the workspace host?`
    : 'netlab-ui was not found (and neither pipx nor uv is on PATH). Configure netlab-ui.executable on the workspace host?';
  const choice = await vscode.window.showInformationMessage(
    prompt, { modal: true }, ...installers.map(item => item.label), 'Configure executable'
  );
  if (choice === 'Configure executable') {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'netlab-ui.executable');
  }
  const picked = installers.find(item => item.label === choice);
  if (!picked || signal.aborted) return;

  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Installing netlab-ui with ${picked.name}…`, cancellable: true },
    async (_progress, token) => {
      const cancel = new AbortController();
      const sub = token.onCancellationRequested(() => cancel.abort());
      try {
        await promisify(execFile)(picked.cmd, picked.args, {
          cwd: os.homedir(),
          signal: AbortSignal.any([signal, cancel.signal])
        });
      } finally {
        sub.dispose();
      }
    }
  );
  try {
    return await startServer(executable, folders, signal);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return startServer(local, folders, signal);
  }
}

function html(uri, token, nativeChat, labPath) {
  const nonce = randomBytes(16).toString('hex');
  const url = new URL(uri.toString());
  url.searchParams.set('token', token);
  url.searchParams.set('vscode', '1');
  if (nativeChat) url.searchParams.set('vscodeChat', '1');
  if (labPath) url.searchParams.set('lab', labPath);
  const src = url.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  return `<!doctype html>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${url.origin}; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'">
    <style>body { padding: 0 } iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0 }</style>
    <iframe title="netlab-ui" src="${src}" allow="clipboard-read; clipboard-write"></iframe>
    <script nonce="${nonce}">
      const vscode = acquireVsCodeApi();
      const frame = document.querySelector('iframe');
      const frameOrigin = new URL(frame.src).origin;
      function syncTheme() {
        const style = getComputedStyle(document.documentElement);
        const vars = {};
        for (const name of style) {
          if (name.startsWith('--vscode-')) vars[name] = style.getPropertyValue(name);
        }
        const bodyClass = document.body.className;
        const mode = document.body.classList.contains('vscode-light') ? 'light' : 'dark';
        frame.contentWindow?.postMessage({ type: 'netlab-ui.vscodeTheme', mode, bodyClass, vars }, frameOrigin);
      }
      frame.addEventListener('load', syncTheme);
      new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
      new MutationObserver(syncTheme).observe(document.body, { attributes: true, attributeFilter: ['class'] });
      window.addEventListener('message', event => {
        if (event.source === frame.contentWindow && event.origin === frameOrigin &&
            event.data === 'netlab-ui.openChat') {
          vscode.postMessage('netlab-ui.openChat');
        } else if (event.source !== frame.contentWindow && event.data?.type === 'netlab-ui.openLab') {
          frame.contentWindow?.postMessage(event.data, frameOrigin);
        }
      });
    </script>`;
}

const HELP_LINKS = [
  { label: 'Netlab Documentation', url: 'https://netlab.tools/', icon: 'book' },
  { label: 'Containerlab Documentation', url: 'https://containerlab.dev/', icon: 'book' },
  { label: 'Browse Labs on GitHub (netlab)', url: 'https://github.com/ipspace/netlab-examples', icon: 'github' },
  { label: 'Join Containerlab Discord server', url: 'https://discord.gg/vAyddtaEV9', icon: 'comment-discussion' },
];

function createLabsTreeProvider(getServer) {
  const onDidChange = new vscode.EventEmitter();
  const section = (label, items, icon, state = vscode.TreeItemCollapsibleState.Expanded, count) => {
    const item = new vscode.TreeItem(label, state);
    item.contextValue = 'netlab-section';
    if (count !== undefined) item.description = `${count}`;
    item.iconPath = new vscode.ThemeIcon(icon);
    item.children = items;
    return item;
  };
  return {
    onDidChangeTreeData: onDidChange.event,
    refresh: () => onDidChange.fire(undefined),
    dispose: () => onDidChange.dispose(),
    getTreeItem: element => element,
    async getChildren(element) {
      if (element) return element.children || [];
      const server = getServer();
      if (!server) return [];
      try {
        const { running, undeployed } = await fetchLabs(server);
        const toItem = lab => {
          const item = new vscode.TreeItem(lab.label, vscode.TreeItemCollapsibleState.None);
          item.description = lab.running
            ? (lab.outsideWorkspace ? 'not in a workspace' : lab.status)
            : lab.filename;
          item.tooltip = lab.path || lab.label;
          item.contextValue = lab.running ? 'netlab-lab-running' : 'netlab-lab-undeployed';
          item.iconPath = new vscode.ThemeIcon(
            lab.running ? 'circle-filled' : 'file-code',
            lab.running ? new vscode.ThemeColor('testing.iconPassed') : undefined
          );
          if (lab.path) {
            item.command = {
              command: 'netlab-ui.open',
              title: 'Open lab',
              arguments: [vscode.Uri.file(lab.path)],
            };
          }
          return item;
        };
        const helpItems = HELP_LINKS.map(link => {
          const item = new vscode.TreeItem(link.label, vscode.TreeItemCollapsibleState.None);
          item.iconPath = new vscode.ThemeIcon(link.icon);
          item.command = {
            command: 'vscode.open',
            title: link.label,
            arguments: [vscode.Uri.parse(link.url)],
          };
          return item;
        });
        const sections = [];
        if (running.length) sections.push(section('Running Labs', running.map(toItem), 'server-process', vscode.TreeItemCollapsibleState.Expanded, running.length));
        if (undeployed.length) sections.push(section('Undeployed Labs', undeployed.map(toItem), 'folder', vscode.TreeItemCollapsibleState.Expanded, undeployed.length));
        sections.push(section('Help & Feedback', helpItems, 'question', vscode.TreeItemCollapsibleState.Collapsed));
        return sections;
      } catch {
        return [];
      }
    },
  };
}

function activate(context) {
  const panels = new Map();
  const servers = new Map();
  const provider = createProvider(vscode);
  const labsTree = createLabsTreeProvider(() => {
    const active = [...servers.values()];
    return active.length ? active[active.length - 1] : null;
  });
  const openChat = async () => {
    try {
      await vscode.commands.executeCommand('workbench.action.chat.open');
    } catch {
      void vscode.window.showWarningMessage('Enable Chat in VS Code or use another agent in the AI agents panel.');
    }
  };
  context.subscriptions.push(
    provider,
    labsTree,
    vscode.window.registerTreeDataProvider('netlab-ui.welcome', labsTree),
    vscode.lm.registerMcpServerDefinitionProvider('netlab-ui.labs', provider),
    vscode.commands.registerCommand('netlab-ui.openChat', openChat),
    vscode.commands.registerCommand('netlab-ui.refreshLabs', () => labsTree.refresh())
  );
  context.subscriptions.push(vscode.commands.registerCommand('netlab-ui.open', async resource => {
    const folders = (vscode.workspace.workspaceFolders || []).map(folder => folder.uri.fsPath);
    let labPath;
    if (resource) {
      const stat = await vscode.workspace.fs.stat(resource);
      if (stat.type & vscode.FileType.Directory) {
        folders.splice(0, folders.length, resource.fsPath);
      } else {
        folders.splice(0, folders.length, path.dirname(resource.fsPath));
        labPath = resource.fsPath;
      }
    }
    const key = JSON.stringify(folders);
    if (panels.has(key)) {
      const existing = panels.get(key);
      existing.reveal();
      if (labPath) void existing.webview.postMessage({ type: 'netlab-ui.openLab', yamlPath: labPath });
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      'netlab-ui', resource ? 'netlab-ui · ' + path.basename(folders[0]) : 'netlab-ui',
      vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] }
    );
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'images', 'icon.png');
    panels.set(key, panel);
    const controller = new AbortController();
    const { signal } = controller;
    panel.onDidDispose(() => {
      panels.delete(key);
      servers.delete(key);
      labsTree.refresh();
      controller.abort();
    });
    try {
      panel.webview.html = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'">
        <p>Starting netlab-ui…</p>`;
      const server = await launch(folders, signal);
      if (!server || signal.aborted) {
        panel.dispose();
        return;
      }
      const uri = await vscode.env.asExternalUri(vscode.Uri.parse(server.origin + '/'));
      if (signal.aborted) return;
      servers.set(key, server);
      labsTree.refresh();
      const name = folders.length === 1 ? path.basename(folders[0]) : vscode.workspace.name || 'labs';
      const nativeChat = await provider.add(server, name, signal).catch(() => {
        if (!signal.aborted) void vscode.window.showWarningMessage('Could not connect netlab-ui to VS Code Chat.');
        return false;
      });
      if (signal.aborted) return;
      panel.webview.onDidReceiveMessage(message => {
        if (nativeChat && message === 'netlab-ui.openChat') void openChat();
      });
      panel.webview.html = html(uri, server.token, nativeChat, labPath);
      server.closed.then(error => {
        if (!signal.aborted) {
          panel.dispose();
          void vscode.window.showErrorMessage('netlab-ui: ' + error.message);
        }
      });
    } catch (error) {
      if (!signal.aborted) {
        const message = error.code === 'ENOENT'
          ? 'Could not find ' + error.path + '. Install pipx or configure netlab-ui.executable on the workspace host.'
          : error.message;
        void vscode.window.showErrorMessage('netlab-ui: ' + message);
      }

      panel.dispose();
    }
  }));
  context.subscriptions.push({ dispose: () => {
    for (const panel of panels.values()) panel.dispose();
  } });
}

module.exports = { activate };
