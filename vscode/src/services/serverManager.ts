import path from 'node:path';
import * as vscode from 'vscode';

import type { NetlabServer } from '../types/netlab.ts';
import { CONTEXT_SERVER_RUNNING } from '../utils/consts.ts';
import { launch } from './launcher.ts';
import type { NetlabMcpProvider } from './mcpProvider.ts';

/**
 * One netlab-ui server per set of workspace folders, kept running for the
 * window's lifetime and shared by the canvas panels and the sidebar.
 */
export class ServerManager implements vscode.Disposable {
  private readonly servers = new Map<string, NetlabServer>();
  private readonly starting = new Map<string, { controller: AbortController; promise: Promise<NetlabServer | null> }>();
  private readonly stops = new Set<AbortController>();
  private readonly changed = new vscode.EventEmitter<void>();

  /** Fires when a server starts or stops. */
  readonly onDidChange = this.changed.event;

  private readonly mcp: NetlabMcpProvider;

  constructor(mcp: NetlabMcpProvider) {
    this.mcp = mcp;
  }

  /** The most recently started server, for views that need just one. */
  active(): NetlabServer | null {
    const all = [...this.servers.values()];
    return all.length ? all[all.length - 1] : null;
  }

  ensure(folders: string[]): Promise<NetlabServer | null> {
    const key = JSON.stringify(folders);
    const running = this.servers.get(key);
    if (running) return Promise.resolve(running);
    const pending = this.starting.get(key);
    if (pending) return pending.promise;

    const controller = new AbortController();
    const promise = (async () => {
      try {
        const server = await launch(folders, controller.signal);
        if (!server || controller.signal.aborted) return null;
        this.servers.set(key, server);
        this.stops.add(controller);
        this.updateContext();
        const name = folders.length === 1 ? path.basename(folders[0]) : vscode.workspace.name || 'labs';
        await this.mcp.add(server, name, controller.signal).catch(() => false);
        void server.closed.then(() => {
          this.stops.delete(controller);
          if (this.servers.get(key) === server) {
            this.servers.delete(key);
            this.updateContext();
            this.changed.fire();
          }
        });
        this.changed.fire();
        return server;
      } finally {
        this.starting.delete(key);
      }
    })();
    this.starting.set(key, { controller, promise });
    return promise;
  }

  private updateContext(): void {
    void vscode.commands.executeCommand('setContext', CONTEXT_SERVER_RUNNING, this.servers.size > 0);
  }

  dispose(): void {
    for (const entry of this.starting.values()) entry.controller.abort();
    for (const controller of this.stops) controller.abort();
    this.changed.dispose();
  }
}
