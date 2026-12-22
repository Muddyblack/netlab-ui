import { randomBytes } from 'node:crypto';
import type * as vscode from 'vscode';

import { ownHost } from '../helpers/index.ts';
import { EXPLORER_READY_TIMEOUT_MS, MSGS_TO_EXTENSION, MSG_EXPLORER_READY, MSG_OPEN_CHAT, MSG_REQUEST_THEME, MSG_THEME } from '../utils/consts.ts';

export const LOADING_HTML = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'">
  <p style="padding: 0 12px">Starting netlab-ui…</p>`;

export interface ShellOptions {
  /** Show the in-app button that opens VS Code's Chat. */
  nativeChat?: boolean;
  /** A topology to open on load. */
  labPath?: string;
  /** Other query parameters for the page. */
  params?: Record<string, string>;
  /** Preferences for the page's local storage (see services/preferences.ts). */
  preferences?: Record<string, string>;
  /** `explorer`: only clab-ui's explorer, for the sidebar. */
  view?: 'explorer';
}

/**
 * A webview shell: netlab-ui in a full-size iframe. It forwards VS Code's
 * theme variables to the iframe and relays messages both ways. Messages from
 * the extension wait until the app in the iframe has started (it asks for the
 * theme once mounted), so none are lost while it loads.
 */
const TOO_OLD = `<p style="padding: 0 12px">The netlab-ui on this host is too old to show its explorer here.
  Update it (<code>uv tool upgrade netlab-ui</code> or <code>pipx upgrade netlab-ui</code>) and reload the window.
  Labs still open with <b>Open netlab-ui</b>.</p>`;

export function shellHtml(uri: vscode.Uri, token: string, options: ShellOptions = {}): string {
  const nonce = randomBytes(16).toString('hex');
  // Its own host name, so pages do not use up each other's connections.
  const url = new URL(ownHost(uri.toString(), options.view ?? options.labPath ?? JSON.stringify(options.params ?? 'home')));
  for (const [name, value] of Object.entries(options.params ?? {})) url.searchParams.set(name, value);
  url.searchParams.set('token', token);
  url.searchParams.set('vscode', '1');
  if (options.nativeChat) url.searchParams.set('vscodeChat', '1');
  if (options.labPath) url.searchParams.set('lab', options.labPath);
  if (options.view) url.searchParams.set('vscodeView', options.view);
  // In the fragment, which is never sent to the server.
  if (options.preferences) url.hash = 'preferences=' + encodeURIComponent(JSON.stringify(options.preferences));
  const src = url.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  return `<!doctype html>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${url.origin}; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'">
    <style>body { padding: 0 } iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0 } #loading { padding: 0 12px }</style>
    <p id="loading">Loading netlab-ui…</p>
    <iframe title="netlab-ui" src="${src}" allow="clipboard-read; clipboard-write"></iframe>
    <script nonce="${nonce}">
      const vscode = acquireVsCodeApi();
      // For VS Code to reopen this tab after a window reload.
      vscode.setState(${JSON.stringify({ labPath: options.labPath }).replaceAll('<', '\\u003c')});
      const frame = document.querySelector('iframe');
      const frameOrigin = new URL(frame.src).origin;
      const toExtension = new Set(${JSON.stringify(MSGS_TO_EXTENSION)});
      let ready = false;
      const pending = [];
      // Explorer-only mode: an older netlab-ui ignores it and would show the whole app.
      const explorerView = ${options.view === 'explorer'};
      let explorerReady = false;
      let explorerChecked = false;
      function checkExplorer() {
        if (!explorerView || explorerReady || explorerChecked) return;
        explorerChecked = true;
        setTimeout(() => {
          if (explorerReady) return;
          frame.remove();
          document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(TOO_OLD)});
        }, ${EXPLORER_READY_TIMEOUT_MS});
      }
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
      frame.addEventListener('load', () => {
        syncTheme();
        checkExplorer();
      });
      new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
      new MutationObserver(syncTheme).observe(document.body, { attributes: true, attributeFilter: ['class'] });
      window.addEventListener('message', event => {
        if (event.source === frame.contentWindow && event.origin === frameOrigin) {
          if (event.data === '${MSG_EXPLORER_READY}') explorerReady = true;
          else if (event.data === '${MSG_OPEN_CHAT}') vscode.postMessage('${MSG_OPEN_CHAT}');
          else if (toExtension.has(event.data?.type)) vscode.postMessage(event.data);
          else if (event.data === '${MSG_REQUEST_THEME}') {
            syncTheme();
            checkExplorer();
            ready = true;
            document.getElementById('loading')?.remove();
            for (const message of pending.splice(0)) frame.contentWindow?.postMessage(message, frameOrigin);
          }
        } else if (event.source !== frame.contentWindow && typeof event.data?.type === 'string' && event.data.type.startsWith('netlab-ui.')) {
          toFrame(event.data);
        }
      });
    </script>`;
}
