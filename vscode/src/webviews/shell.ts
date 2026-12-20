import { randomBytes } from 'node:crypto';
import type * as vscode from 'vscode';

import { MSG_EXPLORER_ACTION, MSG_OPEN_CHAT, MSG_REQUEST_THEME, MSG_THEME } from '../utils/consts.ts';

export const LOADING_HTML = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'">
  <p style="padding: 0 12px">Starting netlab-ui…</p>`;

export interface ShellOptions {
  /** Show the in-app button that opens VS Code's Chat. */
  nativeChat?: boolean;
  /** A topology to open on load. */
  labPath?: string;
  /** `explorer`: only clab-ui's explorer, for the sidebar. */
  view?: 'explorer';
}

/**
 * A webview shell: netlab-ui in a full-size iframe. It forwards VS Code's
 * theme variables to the iframe and relays messages both ways. Messages from
 * the extension wait until the app in the iframe has started (it asks for the
 * theme once mounted), so none are lost while it loads.
 */
export function shellHtml(uri: vscode.Uri, token: string, options: ShellOptions = {}): string {
  const nonce = randomBytes(16).toString('hex');
  const url = new URL(uri.toString());
  url.searchParams.set('token', token);
  url.searchParams.set('vscode', '1');
  if (options.nativeChat) url.searchParams.set('vscodeChat', '1');
  if (options.labPath) url.searchParams.set('lab', options.labPath);
  if (options.view) url.searchParams.set('vscodeView', options.view);
  const src = url.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  return `<!doctype html>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${url.origin}; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'">
    <style>body { padding: 0 } iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0 }</style>
    <iframe title="netlab-ui" src="${src}" allow="clipboard-read; clipboard-write"></iframe>
    <script nonce="${nonce}">
      const vscode = acquireVsCodeApi();
      const frame = document.querySelector('iframe');
      const frameOrigin = new URL(frame.src).origin;
      let ready = false;
      const pending = [];
      function toFrame(message) {
        if (ready) frame.contentWindow?.postMessage(message, frameOrigin);
        else pending.push(message);
      }
      function syncTheme() {
        const style = getComputedStyle(document.documentElement);
        const vars = {};
        for (const name of style) {
          if (name.startsWith('--vscode-')) vars[name] = style.getPropertyValue(name);
        }
        const bodyClass = document.body.className;
        const mode = document.body.classList.contains('vscode-light') ? 'light' : 'dark';
        frame.contentWindow?.postMessage({ type: '${MSG_THEME}', mode, bodyClass, vars }, frameOrigin);
      }
      frame.addEventListener('load', syncTheme);
      new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
      new MutationObserver(syncTheme).observe(document.body, { attributes: true, attributeFilter: ['class'] });
      window.addEventListener('message', event => {
        if (event.source === frame.contentWindow && event.origin === frameOrigin) {
          if (event.data === '${MSG_OPEN_CHAT}') vscode.postMessage('${MSG_OPEN_CHAT}');
          else if (event.data?.type === '${MSG_EXPLORER_ACTION}') vscode.postMessage(event.data);
          else if (event.data === '${MSG_REQUEST_THEME}') {
            syncTheme();
            ready = true;
            for (const message of pending.splice(0)) frame.contentWindow?.postMessage(message, frameOrigin);
          }
        } else if (event.source !== frame.contentWindow && typeof event.data?.type === 'string' && event.data.type.startsWith('netlab-ui.')) {
          toFrame(event.data);
        }
      });
    </script>`;
}
