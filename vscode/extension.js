const vscode = require('vscode');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const os = require('node:os');
const { randomBytes } = require('node:crypto');
const { createProvider } = require('./mcp');
const { startServer } = require('./server');
const { fetchLabs, filterLabs } = require('./labs');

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
        if (event.source === frame.contentWindow && event.origin === frameOrigin) {
          if (event.data === 'netlab-ui.openChat') vscode.postMessage('netlab-ui.openChat');
          else if (event.data === 'netlab-ui.requestVscodeTheme') syncTheme();
        } else if (event.source !== frame.contentWindow && (event.data?.type === 'netlab-ui.openLab' || event.data?.type === 'netlab-ui.openDialog')) {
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

function toNodeItem(node) {
  const isUp = node.status === 'running';
  const item = new vscode.TreeItem(node.name, vscode.TreeItemCollapsibleState.None);
  item.description = [node.status, node.device].filter(Boolean).join(' · ');
  item.tooltip = `${node.name} (${node.status})${node.device ? ' — ' + node.device : ''}`;
  item.contextValue = 'netlab-node';
  item.node = node;
  item.iconPath = new vscode.ThemeIcon(
    isUp ? 'circle-filled' : 'circle-outline',
    isUp ? new vscode.ThemeColor('testing.iconPassed') : new vscode.ThemeColor('testing.iconFailed')
  );
  item.command = {
    command: 'netlab-ui.openNodeTerminal',
    title: 'Open Terminal',
    arguments: [item],
  };
  return item;
}

function toLabItem(lab) {
  const hasNodes = Array.isArray(lab.nodes) && lab.nodes.length > 0;
  const item = new vscode.TreeItem(
    lab.label,
    hasNodes ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None
  );
  item.description = lab.running
    ? (lab.outsideWorkspace ? 'not in a workspace' : lab.status)
    : lab.filename;
  item.tooltip = lab.path || lab.label;
  item.contextValue = lab.running ? 'netlab-lab-running' : 'netlab-lab-undeployed';
  item.lab = lab;
  item.children = hasNodes ? lab.nodes.map(toNodeItem) : [];
  item.iconPath = new vscode.ThemeIcon(
    lab.running ? 'circle-filled' : 'file-code',
    lab.running ? new vscode.ThemeColor('testing.iconPassed') : undefined
  );
  if (lab.path && !hasNodes) {
    item.command = {
      command: 'netlab-ui.open',
      title: 'Open lab',
      arguments: [vscode.Uri.file(lab.path)],
    };
  }
  return item;
}

function createSidebarProviders(getServer) {
  const onRunningChange = new vscode.EventEmitter();
  const onUndeployedChange = new vscode.EventEmitter();
  const onFilesChange = new vscode.EventEmitter();
  let cache = { server: null, promise: null };
  let filter = '';

  const loadLabs = async () => {
    const server = getServer();
    if (!server) return { running: [], undeployed: [] };
    if (cache.server !== server || !cache.promise) {
      cache = {
        server,
        promise: fetchLabs(server).catch(() => ({ running: [], undeployed: [] })),
      };
    }
    return filterLabs(await cache.promise, filter);
  };

  const fireAll = () => {
    onRunningChange.fire(undefined);
    onUndeployedChange.fire(undefined);
    onFilesChange.fire(undefined);
  };

  const setFilter = value => {
    filter = String(value || '').trim();
    void vscode.commands.executeCommand('setContext', 'netlab-ui.hasFilter', Boolean(filter));
    fireAll();
  };

  const refresh = () => {
    cache = { server: null, promise: null };
    fireAll();
  };

  const runningLabs = {
    onDidChangeTreeData: onRunningChange.event,
    getTreeItem: element => element,
    async getChildren(element) {
      if (element) return element.children || [];
      const { running } = await loadLabs();
      return running.map(toLabItem);
    },
  };

  const undeployedLabs = {
    onDidChangeTreeData: onUndeployedChange.event,
    getTreeItem: element => element,
    async getChildren() {
      const { undeployed } = await loadLabs();
      return undeployed.map(toLabItem);
    },
  };

  const files = {
    onDidChangeTreeData: onFilesChange.event,
    getTreeItem: element => element,
    async getChildren() {
      const needle = filter.toLowerCase();
      if (vscode.workspace.workspaceFolders?.length) {
        const found = await vscode.workspace.findFiles('**/*.{yml,yaml}', '**/{node_modules,.git,clab-*,host_vars,group_vars}/**', 100);
        return found
          .filter(uri => !needle || vscode.workspace.asRelativePath(uri, false).toLowerCase().includes(needle))
          .sort((a, b) => a.fsPath.localeCompare(b.fsPath))
          .map(uri => {
            const item = new vscode.TreeItem(vscode.workspace.asRelativePath(uri, false), vscode.TreeItemCollapsibleState.None);
            item.tooltip = uri.fsPath;
            item.iconPath = new vscode.ThemeIcon('file-code');
            item.command = {
              command: 'vscode.open',
              title: 'Open file',
              arguments: [uri],
            };
            return item;
          });
      }
      // No VS Code folder open: fall back to the labs reported by netlab-ui.
      const { running, undeployed } = await loadLabs();
      return [...running, ...undeployed]
        .filter(lab => lab.path)
        .map(lab => {
          const uri = vscode.Uri.file(lab.path);
          const item = new vscode.TreeItem(lab.filename || lab.label, vscode.TreeItemCollapsibleState.None);
          item.description = lab.label;
          item.tooltip = lab.path;
          item.iconPath = new vscode.ThemeIcon('file-code');
          item.command = {
            command: 'vscode.open',
            title: 'Open file',
            arguments: [uri],
          };
          return item;
        });
    },
  };

  const help = {
    getTreeItem: element => element,
    getChildren() {
      return HELP_LINKS.map(link => {
        const item = new vscode.TreeItem(link.label, vscode.TreeItemCollapsibleState.None);
        item.iconPath = new vscode.ThemeIcon(link.icon);
        item.command = {
          command: 'vscode.open',
          title: link.label,
          arguments: [vscode.Uri.parse(link.url)],
        };
        return item;
      });
    },
  };

  return {
    runningLabs,
    undeployedLabs,
    files,
    help,
    refresh,
    setFilter,
    getFilter: () => filter,
    dispose: () => {
      onRunningChange.dispose();
      onUndeployedChange.dispose();
      onFilesChange.dispose();
    },
  };
}

function activate(context) {
  const panels = new Map();
  const servers = new Map();
  const serverControllers = new Map();
  const serverStops = new Set();
  const provider = createProvider(vscode);
  const workspaceFolders = () => (vscode.workspace.workspaceFolders || []).map(folder => folder.uri.fsPath);
  const updateRunningContext = () => {
    void vscode.commands.executeCommand('setContext', 'netlab-ui.serverRunning', servers.size > 0);
  };
  const ensureServer = async folders => {
    const key = JSON.stringify(folders);
    if (servers.has(key)) return servers.get(key);
    if (serverControllers.has(key)) return serverControllers.get(key).promise;
    const controller = new AbortController();
    const promise = (async () => {
      try {
        const server = await launch(folders, controller.signal);
        if (!server || controller.signal.aborted) return null;
        servers.set(key, server);
        updateRunningContext();
        serverStops.add(controller);
        const name = folders.length === 1 ? path.basename(folders[0]) : vscode.workspace.name || 'labs';
        await provider.add(server, name, controller.signal).catch(() => false);
        server.closed.then(() => {
          serverStops.delete(controller);
          if (servers.get(key) === server) {
            servers.delete(key);
            updateRunningContext();
            labsTree.refresh();
          }
        });
        labsTree.refresh();
        return server;
      } finally {
        serverControllers.delete(key);
      }
    })();
    serverControllers.set(key, { controller, promise });
    return promise;
  };
  const labsTree = createSidebarProviders(() => {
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
    vscode.window.registerTreeDataProvider('netlab-ui.runningLabs', labsTree.runningLabs),
    vscode.window.registerTreeDataProvider('netlab-ui.undeployedLabs', labsTree.undeployedLabs),
    vscode.window.registerTreeDataProvider('netlab-ui.files', labsTree.files),
    vscode.window.registerTreeDataProvider('netlab-ui.help', labsTree.help),
    vscode.lm.registerMcpServerDefinitionProvider('netlab-ui.labs', provider),
    vscode.commands.registerCommand('netlab-ui.openChat', openChat),
    vscode.commands.registerCommand('netlab-ui.refreshLabs', () => labsTree.refresh()),
    vscode.commands.registerCommand('netlab-ui.filterLabs', async () => {
      const value = await vscode.window.showInputBox({
        prompt: 'Filter labs and YAML files',
        placeHolder: 'Filter labs, nodes, files…',
        value: labsTree.getFilter(),
      });
      if (value !== undefined) labsTree.setFilter(value);
    }),
    vscode.commands.registerCommand('netlab-ui.clearFilter', () => labsTree.setFilter('')),
    vscode.commands.registerCommand('netlab-ui.openLabFromItem', item => {
      if (item?.lab?.path) return vscode.commands.executeCommand('netlab-ui.open', vscode.Uri.file(item.lab.path));
      return vscode.commands.executeCommand('netlab-ui.open');
    }),
    vscode.commands.registerCommand('netlab-ui.openNodeTerminal', item => {
      const node = item?.node;
      if (!node?.name) return;
      const terminal = vscode.window.createTerminal({
        name: `netlab: ${node.name}`,
        cwd: node.labDir || undefined,
      });
      terminal.show();
      terminal.sendText(`netlab connect ${node.name}`);
    }),
    ...['newLab', 'cloneRepo', 'openImages', 'runningLabs', 'openSettings'].map(cmd => {
      const dialog = cmd === 'openImages' ? 'imageManager' : cmd === 'openSettings' ? 'settings' : cmd;
      return vscode.commands.registerCommand(`netlab-ui.${cmd}`, async () => {
        if (!panels.size) await vscode.commands.executeCommand('netlab-ui.open');
        const active = [...panels.values()];
        const target = active[active.length - 1];
        if (!target) return;
        target.reveal();
        void target.webview.postMessage({ type: 'netlab-ui.openDialog', dialog });
      });
    })
  );
  // Start the shared workspace server immediately so the left sidebar populates without opening a tab first.
  if (workspaceFolders().length) {
    void ensureServer(workspaceFolders()).catch(() => undefined);
  }
  context.subscriptions.push(vscode.commands.registerCommand('netlab-ui.open', async resource => {
    const folders = workspaceFolders();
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
      controller.abort();
    });
    try {
      panel.webview.html = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'">
        <p>Starting netlab-ui…</p>`;
      const server = await ensureServer(folders);
      if (!server || signal.aborted) {
        panel.dispose();
        return;
      }
      const uri = await vscode.env.asExternalUri(vscode.Uri.parse(server.origin + '/'));
      if (signal.aborted) return;
      panel.webview.onDidReceiveMessage(message => {
        if (message === 'netlab-ui.openChat') void openChat();
      });
      panel.webview.html = html(uri, server.token, true, labPath);
      server.closed.then(error => {
        if (!signal.aborted && error) {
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
    for (const entry of serverControllers.values()) entry.controller.abort();
    for (const controller of serverStops) controller.abort();
  } });
}

module.exports = { activate };
