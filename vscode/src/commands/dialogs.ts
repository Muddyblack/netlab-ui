import { type CanvasDialog, openCanvasDialog } from '../webviews/index.ts';

/** Sidebar title buttons that open a netlab-ui dialog, by command name. */
export const DIALOG_COMMANDS: Record<string, CanvasDialog> = {
  newLab: 'newLab',
  cloneRepo: 'cloneRepo',
  openImages: 'imageManager',
  labsOverview: 'labsOverview',
  runningLabs: 'runningLabs',
  openSettings: 'settings',
};

export function openDialog(dialog: CanvasDialog): Promise<void> {
  return openCanvasDialog(dialog);
}
