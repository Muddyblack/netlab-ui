const vscode = require('vscode');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const os = require('node:os');
const { startServer } = require('./server');

async function launch(folders, signal) {
  const executable = vscode.workspace.getConfiguration('netlab-ui').get('executable');
  try {
    return await startServer(executable, folders, signal);
  } catch (error) {
    if (error.code !== 'ENOENT' || executable !== 'netlab-ui') throw error;
  }

  // pipx's bin directory is often missing from a desktop or SSH session's PATH.
  const local = path.join(process.env.PIPX_BIN_DIR || path.join(os.homedir(), '.local', 'bin'), executable);
  try {
    return await startServer(local, folders, signal);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const install = 'Install with pipx';
  const choice = await vscode.window.showInformationMessage(
    'Run “pipx install netlab-ui” on the workspace host?', { modal: true }, install, 'Configure executable'
  );
  if (choice === 'Configure executable') {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'netlab-ui.executable');
  }
  if (choice !== install || signal.aborted) return;
  await promisify(execFile)('pipx', ['install', 'netlab-ui'], { cwd: os.homedir(), signal });
  return startServer(local, folders, signal);
}

function html(uri, token) {
  const url = new URL(uri.toString());
  url.searchParams.set('token', token);
  const src = url.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  return `<!doctype html>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${url.origin}; style-src 'unsafe-inline'">
    <style>body { padding: 0 } iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0 }</style>
    <iframe title="netlab-ui" src="${src}" allow="clipboard-read; clipboard-write"></iframe>`;
}

function activate(context) {
  const panels = new Map();
  context.subscriptions.push(vscode.commands.registerCommand('netlab-ui.open', async resource => {
    const folders = (vscode.workspace.workspaceFolders || []).map(folder => folder.uri.fsPath);
    if (resource) {
      const stat = await vscode.workspace.fs.stat(resource);
      folders.splice(0, folders.length, stat.type & vscode.FileType.Directory
        ? resource.fsPath : path.dirname(resource.fsPath));
    }
    const key = JSON.stringify(folders);
    if (panels.has(key)) {
      panels.get(key).reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      'netlab-ui', resource ? 'netlab-ui · ' + path.basename(folders[0]) : 'netlab-ui',
      vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] }
    );
    panels.set(key, panel);
    const controller = new AbortController();
    const { signal } = controller;
    panel.onDidDispose(() => {
      panels.delete(key);
      controller.abort();
    });
    try {
      panel.webview.html = '<p>Starting netlab-ui…</p>';
      const server = await launch(folders, signal);
      if (!server || signal.aborted) {
        panel.dispose();
        return;
      }
      const uri = await vscode.env.asExternalUri(vscode.Uri.parse(server.origin + '/'));
      if (signal.aborted) return;
      panel.webview.html = html(uri, server.token);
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
