import * as vscode from 'vscode';

import type { NetlabServer } from '../types/netlab.ts';
import { BADGE_REFRESH_MS, CONTEXT_LAB_FILES } from '../utils/consts.ts';
import type { ServerManager } from './serverManager.ts';

async function fetchLabPaths(server: NetlabServer): Promise<string[]> {
  const res = await fetch(`${server.origin}/api/lab/files`, { headers: { Authorization: `Bearer ${server.token}` } });
  if (!res.ok) return [];
  const files = await res.json() as { path?: unknown }[];
  return Array.isArray(files) ? files.map(f => f?.path).filter((p): p is string => typeof p === 'string') : [];
}

/**
 * The topology files netlab-ui found, as a context key, so the graph button
 * and run menu show only on netlab topologies (`resourcePath in …`).
 */
export class LabFilesContext implements vscode.Disposable {
  private readonly subscriptions: vscode.Disposable[] = [];
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly servers: ServerManager;

  constructor(servers: ServerManager) {
    this.servers = servers;
    this.subscriptions.push(
      servers.onDidChange(() => void this.refresh()),
      vscode.workspace.onDidSaveTextDocument(doc => {
        if (/\.ya?ml$/i.test(doc.fileName)) void this.refresh();
      }),
      vscode.workspace.onDidCreateFiles(() => void this.refresh()),
      vscode.workspace.onDidDeleteFiles(() => void this.refresh()),
    );
    this.timer = setInterval(() => void this.refresh(), BADGE_REFRESH_MS * 4);
    this.timer.unref?.();
    void this.refresh();
  }

  async refresh(): Promise<void> {
    const server = this.servers.active();
    const paths = server ? await fetchLabPaths(server).catch(() => []) : [];
    void vscode.commands.executeCommand('setContext', CONTEXT_LAB_FILES, paths);
  }

  dispose(): void {
    clearInterval(this.timer);
    for (const subscription of this.subscriptions) subscription.dispose();
  }
}
