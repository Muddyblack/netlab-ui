import type * as vscode from 'vscode';

import type { NetlabMcpProvider, Preferences, ServerManager } from './services/index.ts';

// Shared extension state, set once in activate() (the containerlab extension's pattern).
export let extensionContext: vscode.ExtensionContext;
export let mcpProvider: NetlabMcpProvider;
export let serverManager: ServerManager;
export let preferences: Preferences;

export function initGlobals(state: {
  context: vscode.ExtensionContext;
  mcp: NetlabMcpProvider;
  servers: ServerManager;
  prefs: Preferences;
}): void {
  extensionContext = state.context;
  mcpProvider = state.mcp;
  serverManager = state.servers;
  preferences = state.prefs;
}

export function workspaceFolderPaths(folders: readonly vscode.WorkspaceFolder[] | undefined): string[] {
  return (folders || []).map(folder => folder.uri.fsPath);
}
