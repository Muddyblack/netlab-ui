import * as vscode from 'vscode';

import { fetchRunningLabCount } from '../helpers/index.ts';
import type { ServerManager } from '../services/index.ts';
import { BADGE_REFRESH_MS, VIEW_BADGE_PROXY } from '../utils/consts.ts';

/**
 * The number of running labs on the activity bar icon. VS Code shows a view's
 * badge on its container, so this hidden, empty tree view only carries the
 * badge (the containerlab extension's "activity badge proxy").
 */
export class RunningLabsBadge implements vscode.Disposable {
  private readonly view: vscode.TreeView<never>;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly subscription: vscode.Disposable;
  private readonly servers: ServerManager;

  constructor(servers: ServerManager) {
    this.servers = servers;
    this.view = vscode.window.createTreeView<never>(VIEW_BADGE_PROXY, {
      treeDataProvider: { getTreeItem: item => item, getChildren: () => [] },
    });
    this.subscription = servers.onDidChange(() => void this.refresh());
    this.timer = setInterval(() => void this.refresh(), BADGE_REFRESH_MS);
    this.timer.unref?.();
    void this.refresh();
  }

  async refresh(): Promise<void> {
    const server = this.servers.active();
    const running = server ? await fetchRunningLabCount(server).catch(() => 0) : 0;
    this.view.badge = running
      ? { value: running, tooltip: `${running} running lab${running === 1 ? '' : 's'}` }
      : undefined;
  }

  dispose(): void {
    clearInterval(this.timer);
    this.subscription.dispose();
    this.view.dispose();
  }
}
