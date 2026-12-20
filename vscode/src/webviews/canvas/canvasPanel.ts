import path from 'node:path';
import * as vscode from 'vscode';

import { extensionContext, serverManager, workspaceFolderPaths } from '../../globals.ts';
import { foldersForLab, labOfAction, labTitle } from '../../helpers/index.ts';
import { MSG_OPEN_CHAT, MSG_OPEN_DIALOG, MSG_OPEN_FILE, MSG_OPEN_LAB_TAB, PANEL_VIEW_TYPE } from '../../utils/consts.ts';
import { LOADING_HTML, shellHtml } from '../shell.ts';

/**
 * Editor tabs, like the containerlab extension's topology viewer: one per lab
 * (`lab:<topology path>`), plus a start page per set of folders
 * (`home:<folders>`) when netlab-ui is opened without a lab.
 */
const panels = new Map<string, vscode.WebviewPanel>();
let lastActive: vscode.WebviewPanel | undefined;

/** The dialogs netlab-ui opens on a `netlab-ui.openDialog` message. */
export type CanvasDialog = 'newLab' | 'cloneRepo' | 'imageManager' | 'runningLabs' | 'settings';

function workspaceFolders(): string[] {
  return workspaceFolderPaths(vscode.workspace.workspaceFolders);
}

function onPanelMessage(message: unknown): void {
  const data = message as { type?: string; yamlPath?: unknown; path?: unknown } | string | null;
  if (data === MSG_OPEN_CHAT) {
    void vscode.commands.executeCommand('netlab-ui.openChat');
  } else if (typeof data === 'object' && data?.type === MSG_OPEN_LAB_TAB && typeof data.yamlPath === 'string') {
    void openLabTab(data.yamlPath);
  } else if (typeof data === 'object' && data?.type === MSG_OPEN_FILE && typeof data.path === 'string') {
    void vscode.window.showTextDocument(vscode.Uri.file(data.path), { preview: false });
  }
}

async function showPanel(key: string, folders: string[], title: string, labPath?: string): Promise<vscode.WebviewPanel | undefined> {
  const existing = panels.get(key);
  if (existing) {
    existing.reveal();
    return existing;
  }

  const panel = vscode.window.createWebviewPanel(
    PANEL_VIEW_TYPE, title, vscode.ViewColumn.Active,
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] },
  );
  panel.iconPath = vscode.Uri.joinPath(extensionContext.extensionUri, 'images', 'icon.png');
  panels.set(key, panel);
  lastActive = panel;
  const controller = new AbortController();
  const { signal } = controller;
  panel.onDidChangeViewState(event => {
    if (event.webviewPanel.active) lastActive = event.webviewPanel;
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
    panel.webview.onDidReceiveMessage(onPanelMessage);
    panel.webview.html = shellHtml(uri, server.token, { nativeChat: true, labPath });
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
  return showPanel('lab:' + yamlPath, foldersForLab(yamlPath, workspaceFolders()), labTitle(yamlPath), yamlPath);
}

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
    void vscode.window.showTextDocument(vscode.Uri.file(file.path), { preview: false });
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
  const panel = await anyCanvas();
  panel?.reveal();
  void panel?.webview.postMessage({ type: MSG_OPEN_DIALOG, dialog });
}

export function disposeCanvasPanels(): void {
  for (const panel of panels.values()) panel.dispose();
}
