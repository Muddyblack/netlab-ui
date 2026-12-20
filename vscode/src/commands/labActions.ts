import * as vscode from 'vscode';

import { labSessionArg } from '../helpers/index.ts';
import { MSG_EXPLORER_ACTION } from '../utils/consts.ts';
import { openLabTab, runExplorerAction } from '../webviews/index.ts';

/**
 * Lab commands on a topology file's editor tab (the graph button and the run
 * menu), as the containerlab extension has them. Each runs in the lab's own
 * tab, through the same explorer action the sidebar uses.
 */
export const LAB_ACTION_COMMANDS: Record<string, string> = {
  'netlab-ui.lab.deploy': 'deployLab',
  'netlab-ui.lab.destroy': 'destroyLab',
  'netlab-ui.lab.restart': 'netlabRestart',
  'netlab-ui.lab.initial': 'netlabInitial',
  'netlab-ui.lab.validate': 'netlabValidate',
  'netlab-ui.lab.collect': 'netlabCollect',
};

/** The topology a command is about: the clicked file, else the active editor's. */
function topologyPath(resource?: vscode.Uri): string | undefined {
  const uri = resource instanceof vscode.Uri ? resource : vscode.window.activeTextEditor?.document.uri;
  return uri?.scheme === 'file' ? uri.fsPath : undefined;
}

export async function openLabGraph(resource?: vscode.Uri): Promise<void> {
  const yamlPath = topologyPath(resource);
  if (yamlPath) await openLabTab(yamlPath);
}

export async function runLabAction(name: string, resource?: vscode.Uri): Promise<void> {
  const yamlPath = topologyPath(resource);
  if (!yamlPath) return;
  // Unsaved edits would not be what netlab deploys.
  const open = vscode.workspace.textDocuments.find(doc => doc.uri.fsPath === yamlPath);
  if (open?.isDirty) await open.save();
  await runExplorerAction({ type: MSG_EXPLORER_ACTION, name, args: [labSessionArg(yamlPath)] });
}
