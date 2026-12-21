import * as vscode from 'vscode';

import { extensionContext } from '../globals.ts';
import { sharedHost } from '../helpers/index.ts';
import { WEB_PANEL_VIEW_TYPE } from '../utils/consts.ts';

const panels = new Map<string, vscode.WebviewPanel>();

function isWebAddress(address: string): boolean {
  return /^https?:\/\//i.test(address) && URL.canParse(address);
}

/** Open an address in the user's browser. */
export async function openExternal(address: string): Promise<void> {
  if (isWebAddress(address)) await vscode.env.openExternal(vscode.Uri.parse(sharedHost(address)));
}

/** A web page of the lab (a Grafana dashboard) in its own tab, next to the lab's. */
export async function openWebPage(address: string, title: string): Promise<void> {
  if (!isWebAddress(address)) return;
  const page = sharedHost(address);
  const existing = panels.get(page);
  if (existing) {
    existing.reveal();
    return;
  }
  // Over Remote SSH this forwards the port, so the page loads here too.
  const uri = await vscode.env.asExternalUri(vscode.Uri.parse(page));
  const url = new URL(uri.toString(true));
  // Grafana without its own top bar and menu; "Open in Browser" has the full one.
  if (url.pathname.startsWith('/d/')) url.searchParams.set('kiosk', '');
  const panel = vscode.window.createWebviewPanel(
    WEB_PANEL_VIEW_TYPE, title, vscode.ViewColumn.Active,
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] },
  );
  panel.iconPath = vscode.Uri.joinPath(extensionContext.extensionUri, 'images', 'icon.png');
  panels.set(page, panel);
  panel.onDidDispose(() => panels.delete(page));
  const src = url.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  panel.webview.html = `<!doctype html>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${url.origin}; style-src 'unsafe-inline'">
    <style>body { padding: 0 } iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0 }</style>
    <iframe title="Web page" src="${src}"></iframe>`;
}

/** The tab bar's button on such a tab. */
export async function openWebPageInBrowser(): Promise<void> {
  const page = [...panels].find(([, panel]) => panel.active)?.[0];
  if (page) await openExternal(page);
}

export function disposeWebPagePanels(): void {
  for (const panel of panels.values()) panel.dispose();
}
