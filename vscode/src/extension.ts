import * as vscode from 'vscode';

import * as cmd from './commands/index.ts';
import { initGlobals, serverManager, workspaceFolderPaths } from './globals.ts';
import { ServerManager, createMcpProvider } from './services/index.ts';
import { RunningLabsBadge } from './treeView/index.ts';
import { VIEW_EXPLORER } from './utils/consts.ts';
import { ExplorerViewProvider, disposeCanvasPanels } from './webviews/index.ts';

function registerCommands(context: vscode.ExtensionContext): void {
  const commands: [string, (...args: never[]) => unknown][] = [
    ['netlab-ui.open', cmd.open],
    ['netlab-ui.openChat', cmd.openChat],
    ...Object.entries(cmd.DIALOG_COMMANDS).map(
      ([name, dialog]) => [`netlab-ui.${name}`, () => cmd.openDialog(dialog)] as [string, () => unknown],
    ),
  ];
  for (const [id, handler] of commands) {
    context.subscriptions.push(vscode.commands.registerCommand(id, handler));
  }
}

function registerViews(context: vscode.ExtensionContext): void {
  const explorer = new ExplorerViewProvider();
  context.subscriptions.push(
    explorer,
    vscode.window.registerWebviewViewProvider(VIEW_EXPLORER, explorer, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    new RunningLabsBadge(serverManager),
  );
}

export function activate(context: vscode.ExtensionContext): void {
  const mcp = createMcpProvider(vscode);
  const servers = new ServerManager(mcp);
  initGlobals({ context, mcp, servers });

  context.subscriptions.push(
    { dispose: disposeCanvasPanels },
    servers,
    mcp,
    vscode.lm.registerMcpServerDefinitionProvider('netlab-ui.labs', mcp),
  );
  registerCommands(context);
  registerViews(context);

  // Start the shared workspace server right away so the explorer fills without opening a tab first.
  const folders = workspaceFolderPaths(vscode.workspace.workspaceFolders);
  if (folders.length) void serverManager.ensure(folders).catch(() => undefined);
}

export function deactivate(): void {}
