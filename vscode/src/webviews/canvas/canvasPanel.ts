import path from 'node:path';
import * as vscode from 'vscode';

import { extensionContext, serverManager, workspaceFolderPaths } from '../../globals.ts';
import { MSG_OPEN_CHAT, MSG_OPEN_DIALOG, MSG_OPEN_LAB, PANEL_VIEW_TYPE } from '../../utils/consts.ts';
import { LOADING_HTML, shellHtml } from '../shell.ts';

/** Open canvas panels, one per set of workspace folders. */
const panels = new Map<string, vscode.WebviewPanel>();

/** The dialogs netlab-ui opens on a `netlab-ui.openDialog` message. */
export type CanvasDialog = 'newLab' | 'cloneRepo' | 'imageManager' | 'runningLabs' | 'settings';

function workspaceKey(): string {
  return JSON.stringify(workspaceFolderPaths(vscode.workspace.workspaceFolders));
}

/**
 * Show netlab-ui for the workspace, or for a folder or topology file
 * (`resource`), which it then opens.
 */
export async function openCanvas(resource?: vscode.Uri): Promise<void> {
  const folders = workspaceFolderPaths(vscode.workspace.workspaceFolders);
  let labPath: string | undefined;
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
  const existing = panels.get(key);
  if (existing) {
    existing.reveal();
    if (labPath) void existing.webview.postMessage({ type: MSG_OPEN_LAB, yamlPath: labPath });
    return;
  }

  const panel = vscode.window.createWebviewPanel(
    PANEL_VIEW_TYPE, resource ? 'netlab-ui · ' + path.basename(folders[0]) : 'netlab-ui',
    vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] },
  );
  panel.iconPath = vscode.Uri.joinPath(extensionContext.extensionUri, 'images', 'icon.png');
  panels.set(key, panel);
  const controller = new AbortController();
  const { signal } = controller;
  panel.onDidDispose(() => {
    panels.delete(key);
    controller.abort();
  });
  try {
    panel.webview.html = LOADING_HTML;
    const server = await serverManager.ensure(folders);
    if (!server || signal.aborted) {
      panel.dispose();
      return;
    }
    const uri = await vscode.env.asExternalUri(vscode.Uri.parse(server.origin + '/'));
    if (signal.aborted) return;
    panel.webview.onDidReceiveMessage(message => {
      if (message === MSG_OPEN_CHAT) void vscode.commands.executeCommand('netlab-ui.openChat');
    });
    panel.webview.html = shellHtml(uri, server.token, { nativeChat: true, labPath });
    void server.closed.then(error => {
      if (!signal.aborted && error) {
        panel.dispose();
        void vscode.window.showErrorMessage('netlab-ui: ' + error.message);
      }
    });
  } catch (error) {
    if (!signal.aborted) {
      const err = error as NodeJS.ErrnoException;
      const message = err.code === 'ENOENT'
        ? 'Could not find ' + err.path + '. Install pipx or configure netlab-ui.executable on the workspace host.'
        : err.message;
      void vscode.window.showErrorMessage('netlab-ui: ' + message);
    }
    panel.dispose();
  }
}

/**
 * Hand a message to the workspace's canvas, opening it if needed. The panel's
 * shell holds it until netlab-ui in the panel has started.
 */
export async function sendToCanvas(message: { type: string; [key: string]: unknown }): Promise<void> {
  if (!panels.has(workspaceKey())) await openCanvas();
  const target = panels.get(workspaceKey());
  if (!target) return;
  target.reveal(undefined, true);
  void target.webview.postMessage(message);
}

/** Open one of netlab-ui's dialogs in the workspace's canvas. */
export function openCanvasDialog(dialog: CanvasDialog): Promise<void> {
  return sendToCanvas({ type: MSG_OPEN_DIALOG, dialog });
}

export function disposeCanvasPanels(): void {
  for (const panel of panels.values()) panel.dispose();
}
