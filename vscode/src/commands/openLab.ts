import type * as vscode from 'vscode';

import { openCanvas } from '../webviews/index.ts';

/** `netlab-ui.open`: from the palette, the title bar or the Explorer context menu. */
export async function open(resource?: vscode.Uri): Promise<void> {
  await openCanvas(resource);
}
