import * as vscode from 'vscode';

import { preferences, serverManager, workspaceFolderPaths } from '../../globals.ts';
import { MSG_EXPLORER_ACTION } from '../../utils/consts.ts';
import { runExplorerAction } from '../canvas/canvasPanel.ts';
import { handlePageMessage } from '../pageMessages.ts';
import { LOADING_HTML, shellHtml } from '../shell.ts';

const STOPPED_HTML = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'">
  <p style="padding: 0 12px">netlab-ui is not running. Run <b>Open netlab-ui</b> to start it.</p>`;

/**
 * The sidebar: clab-ui's explorer, as in the containerlab extension. It is
 * netlab-ui in explorer-only mode; its actions run in the canvas panel.
 */
export class ExplorerViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private shownOrigin: string | undefined;
  private readonly subscriptions: vscode.Disposable[] = [];

  constructor() {
    // Follow the shared server when it stops or another one starts; never restart it from here.
    this.subscriptions.push(serverManager.onDidChange(() => void this.render(false)));
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    this.shownOrigin = undefined;
    view.webview.options = { enableScripts: true, localResourceRoots: [] };
    view.webview.onDidReceiveMessage(message => {
      if (handlePageMessage(message)) return;
      if (message?.type === MSG_EXPLORER_ACTION) void runExplorerAction(message);
    });
    view.onDidDispose(() => {
      if (this.view === view) this.view = undefined;
    });
    void this.render();
  }

  private async render(start = true): Promise<void> {
    const view = this.view;
    if (!view) return;
    try {
      if (start && !this.shownOrigin) view.webview.html = LOADING_HTML;
      const folders = workspaceFolderPaths(vscode.workspace.workspaceFolders);
      const server = start ? await serverManager.ensure(folders) : serverManager.active();
      if (this.view !== view) return;
      if (!server) {
        this.shownOrigin = undefined;
        view.webview.html = STOPPED_HTML;
        return;
      }
      // Re-rendering the same server would reload the explorer and lose its state.
      if (this.shownOrigin === server.origin) return;
      const uri = await vscode.env.asExternalUri(vscode.Uri.parse(server.origin + '/'));
      if (this.view !== view) return;
      this.shownOrigin = server.origin;
      view.webview.html = shellHtml(uri, server.token, { view: 'explorer', preferences: preferences.all() });
    } catch (error) {
      if (this.view !== view) return;
      this.shownOrigin = undefined;
      const message = String((error as Error)?.message ?? error).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
      view.webview.html = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'">
        <p style="padding: 0 12px">netlab-ui did not start: ${message}</p>`;
    }
  }

  dispose(): void {
    for (const subscription of this.subscriptions) subscription.dispose();
  }
}
