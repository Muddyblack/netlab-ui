import path from 'node:path';
import * as vscode from 'vscode';

import { extensionContext, preferences } from '../globals.ts';
import { MSG_OPEN_CHAT, MSG_OPEN_DOCUMENT, MSG_OPEN_EXTERNAL, MSG_OPEN_FILE, MSG_OPEN_WEB_PAGE, MSG_SAVE_PREFERENCE } from '../utils/consts.ts';
import { openExternal, openWebPage } from './webPagePanel.ts';

export async function openFile(path: string): Promise<void> {
  // `vscode.open` picks the right editor for any file: text, image, notebook, …
  await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(path), { preview: false });
}

/** Generated output, in an editor: an SVG as an image, anything else as text. */
async function openDocument(name: string, content: string): Promise<void> {
  const dir = extensionContext.globalStorageUri;
  await vscode.workspace.fs.createDirectory(dir);
  const file = vscode.Uri.joinPath(dir, path.basename(name));
  await vscode.workspace.fs.writeFile(file, new TextEncoder().encode(content));
  if (/\.svg$/i.test(file.path)) await vscode.commands.executeCommand('vscode.openWith', file, 'imagePreview.previewEditor');
  else await openFile(file.fsPath);
}

/** Messages the sidebar and the lab tabs handle alike: true when this was one. */
export function handlePageMessage(message: unknown): boolean {
  if (message === MSG_OPEN_CHAT) {
    void vscode.commands.executeCommand('netlab-ui.openChat');
    return true;
  }
  const data = message as { type?: unknown; url?: unknown; path?: unknown; name?: unknown; title?: unknown; content?: unknown; key?: unknown; value?: unknown } | null;
  if (data?.type === MSG_SAVE_PREFERENCE) {
    preferences.save(data.key, data.value);
  } else if (data?.type === MSG_OPEN_EXTERNAL && typeof data.url === 'string') {
    void openExternal(data.url);
  } else if (data?.type === MSG_OPEN_WEB_PAGE && typeof data.url === 'string') {
    void openWebPage(data.url, String(data.title || 'Web page'));
  } else if (data?.type === MSG_OPEN_DOCUMENT && typeof data.name === 'string' && typeof data.content === 'string') {
    void openDocument(data.name, data.content);
  } else if (data?.type === MSG_OPEN_FILE && typeof data.path === 'string') {
    void openFile(data.path);
  } else {
    return false;
  }
  return true;
}
