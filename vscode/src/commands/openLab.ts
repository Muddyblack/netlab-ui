import type * as vscode from 'vscode';

import { openCanvas } from '../webviews/index.ts';

/** `netlab-ui.open`: from the palette, the title bar or the Explorer context menu. */
export function open(resource?: vscode.Uri): Promise<void> {
  return openCanvas(resource);
}
