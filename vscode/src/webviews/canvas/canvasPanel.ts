import path from 'node:path';
import * as vscode from 'vscode';

import { extensionContext, preferences, serverManager, workspaceFolderPaths } from '../../globals.ts';
import { foldersForLab, labOfAction, labTitle } from '../../helpers/index.ts';
import { openTerminal } from '../../services/index.ts';
import { MSG_EXPLORER_ACTION, MSG_OPEN_DIALOG, MSG_OPEN_LAB_TAB, MSG_OPEN_PAGE, MSG_OPEN_TERMINAL, MSG_PANEL_VISIBLE, PANEL_VIEW_TYPE } from '../../utils/consts.ts';
import { handlePageMessage, openFile } from '../pageMessages.ts';
import { LOADING_HTML, type ShellOptions, shellHtml } from '../shell.ts';

/**
 * Editor tabs, like the containerlab extension's topology viewer: one per lab
 * (`lab:<topology path>`), plus a start page per set of folders
 * (`home:<folders>`) when netlab-ui is opened without a lab.
 */
const panels = new Map<string, vscode.WebviewPanel>();
let lastActive: vscode.WebviewPanel | undefined;

/** The dialogs netlab-ui opens on a `netlab-ui.openDialog` message. */
export type CanvasDialog = 'newLab' | 'cloneRepo' | 'imageManager' | 'labsOverview' | 'runningLabs' | 'settings';

function workspaceFolders(): string[] {
  return workspaceFolderPaths(vscode.workspace.workspaceFolders);
}

/** `folders`: the server the page came from. */
function onPanelMessage(message: unknown, folders: string[]): void {
  if (handlePageMessage(message)) return;
  const data = message as { type?: unknown; yamlPath?: unknown; params?: unknown; title?: unknown } | null;
  if (data?.type === MSG_OPEN_PAGE && data.params && typeof data.params === 'object') {
    const params = Object.fromEntries(Object.entries(data.params).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    void showPanel('page:' + JSON.stringify(params), folders, String(data.title || 'netlab-ui'), { params });
  }
  // From the labs overview: a card's action runs in its lab's tab, as the sidebar's do.
  if (data?.type === MSG_EXPLORER_ACTION) void runExplorerAction(data as { type: string });
  if (data?.type === MSG_OPEN_TERMINAL) {
    void serverManager.ensure(folders)
      .then(server => server && openTerminal(server, data as Record<string, unknown>))
      .catch((error: Error) => vscode.window.showErrorMessage('netlab-ui: ' + error.message));
  }
  if (data?.type === MSG_OPEN_LAB_TAB && typeof data.yamlPath === 'string') void openLabTab(data.yamlPath);
}

type Page = Pick<ShellOptions, 'labPath' | 'params'>;

async function showPanel(key: string, folders: string[], title: string, page: Page = {}): Promise<vscode.WebviewPanel | undefined> {
  const existing = panels.get(key);
  if (existing) {
    existing.reveal();
    return existing;
  }
  const panel = vscode.window.createWebviewPanel(
    PANEL_VIEW_TYPE, title, vscode.ViewColumn.Active,
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] },
  );
  lastActive = panel;
  return loadPanel(panel, key, folders, page);
}

/** Show netlab-ui in a new tab, or in one VS Code reopened. */
async function loadPanel(panel: vscode.WebviewPanel, key: string, folders: string[], page: Page): Promise<vscode.WebviewPanel | undefined> {
  panel.iconPath = vscode.Uri.joinPath(extensionContext.extensionUri, 'images', 'icon.png');
  panels.set(key, panel);
  const controller = new AbortController();
  const { signal } = controller;
  panel.onDidChangeViewState(event => {
    if (event.webviewPanel.active) lastActive = event.webviewPanel;
    void event.webviewPanel.webview.postMessage({ type: MSG_PANEL_VISIBLE, visible: event.webviewPanel.visible });
  });
  panel.onDidDispose(() => {
    panels.delete(key);
    if (lastActive === panel) lastActive = undefined;
    controller.abort();
  });
  try {
    panel.webview.html = LOADING_HTML;
    const server = await serverManager.ensure(folders);
    if (!server || signal.aborted) {
      panel.dispose();
      return undefined;
    }
    const uri = await vscode.env.asExternalUri(vscode.Uri.parse(server.origin + '/'));
    if (signal.aborted) return undefined;
    panel.webview.onDidReceiveMessage(message => onPanelMessage(message, folders));
    panel.webview.html = shellHtml(uri, server.token, { nativeChat: true, ...page, preferences: preferences.all() });
    void server.closed.then(error => {
      if (!signal.aborted && error) {
        panel.dispose();
        void vscode.window.showErrorMessage('netlab-ui: ' + error.message);
      }
    });
    return panel;
  } catch (error) {
    if (!signal.aborted) {
      const err = error as NodeJS.ErrnoException;
      const message = err.code === 'ENOENT'
        ? 'Could not find ' + err.path + '. Install pipx or configure netlab-ui.executable on the workspace host.'
        : err.message;
      void vscode.window.showErrorMessage('netlab-ui: ' + message);
    }
    panel.dispose();
    return undefined;
  }
}

/** A lab's own editor tab, opened or revealed. */
export function openLabTab(yamlPath: string): Promise<vscode.WebviewPanel | undefined> {
  return showPanel('lab:' + yamlPath, foldersForLab(yamlPath, workspaceFolders()), labTitle(yamlPath), { labPath: yamlPath });
}

/** Reopens the lab tabs that were open when the window was reloaded or closed. */
export const panelSerializer: vscode.WebviewPanelSerializer = {
  async deserializeWebviewPanel(panel, state) {
    const labPath = (state as { labPath?: unknown } | undefined)?.labPath;
    const exists = typeof labPath === 'string' && await vscode.workspace.fs.stat(vscode.Uri.file(labPath)).then(() => true, () => false);
    if (!exists || panels.has('lab:' + labPath)) {
      panel.dispose();
      return;
    }
    panel.webview.options = { enableScripts: true, localResourceRoots: [] };
    // Not awaited: VS Code waits for this before it shows the tab.
    void loadPanel(panel, 'lab:' + labPath, foldersForLab(labPath, workspaceFolders()), { labPath });
  },
};

/**
 * `netlab-ui.open`: a topology file opens in its own tab; a folder, or
 * nothing, opens netlab-ui's start page for that folder or the workspace.
 */
export async function openCanvas(resource?: vscode.Uri): Promise<vscode.WebviewPanel | undefined> {
  let folders = workspaceFolders();
  if (resource) {
    const stat = await vscode.workspace.fs.stat(resource);
    if (!(stat.type & vscode.FileType.Directory)) return openLabTab(resource.fsPath);
    folders = [resource.fsPath];
  }
  const title = resource ? 'netlab-ui · ' + path.basename(folders[0]) : 'netlab-ui';
  return showPanel('home:' + JSON.stringify(folders), folders, title);
}

/** The tab to show something that is about no lab in: the last one used, else the start page. */
async function anyCanvas(): Promise<vscode.WebviewPanel | undefined> {
  return lastActive ?? [...panels.values()].at(-1) ?? openCanvas();
}

/**
 * Run an explorer action from the sidebar in the tab of the lab it is about
 * (opening that tab is all `openLab` needs), or in any tab when it is about
 * no lab. A new tab's shell holds the message until netlab-ui has started.
 */
export async function runExplorerAction(message: { type: string; name?: unknown; args?: unknown }): Promise<void> {
  const [first] = Array.isArray(message.args) ? message.args : [];
  const file = first as { endpointId?: unknown; path?: unknown } | undefined;
  if (message.name === 'openFileTab' && typeof file?.path === 'string' && (!file.endpointId || file.endpointId === 'local')) {
    await openFile(file.path);
    return;
  }
  const lab = labOfAction(message);
  if (lab) {
    const panel = await openLabTab(lab);
    if (message.name !== 'openLab') void panel?.webview.postMessage(message);
    return;
  }
  const panel = await anyCanvas();
  panel?.reveal(undefined, true);
  void panel?.webview.postMessage(message);
}

/** Open one of netlab-ui's dialogs in a canvas tab. */
export async function openCanvasDialog(dialog: CanvasDialog): Promise<void> {
  // The overview is about every lab: on the start page, not over one of them.
  const panel = await (dialog === 'labsOverview' ? openCanvas() : anyCanvas());
  panel?.reveal();
  void panel?.webview.postMessage({ type: MSG_OPEN_DIALOG, dialog });
}

export function disposeCanvasPanels(): void {
  for (const panel of panels.values()) panel.dispose();
}
