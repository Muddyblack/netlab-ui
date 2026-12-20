import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import * as vscode from 'vscode';

import type { NetlabServer } from '../types/netlab.ts';
import { startServer } from './server.ts';

const run = promisify(execFile);

async function hasCommand(cmd: string): Promise<boolean> {
  try {
    await run(cmd, ['--version'], { timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}

function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
}

/**
 * Start netlab-ui for these folders: the configured executable, then the
 * pipx/uv bin directory, then offer to install it.
 */
export async function launch(folders: string[], signal: AbortSignal): Promise<NetlabServer | undefined> {
  const executable = vscode.workspace.getConfiguration('netlab-ui').get<string>('executable') || 'netlab-ui';
  try {
    return await startServer(executable, folders, signal);
  } catch (error) {
    if (!isNotFound(error) || executable !== 'netlab-ui') throw error;
  }

  // pipx and uv tool bin directories are often missing from a desktop or SSH session's PATH.
  const local = path.join(process.env.PIPX_BIN_DIR || path.join(os.homedir(), '.local', 'bin'), executable);
  try {
    return await startServer(local, folders, signal);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }

  const installers: { label: string; name: string; cmd: string; args: string[] }[] = [];
  if (await hasCommand('pipx')) installers.push({ label: 'Install with pipx', name: 'pipx', cmd: 'pipx', args: ['install', 'netlab-ui'] });
  if (await hasCommand('uv')) installers.push({ label: 'Install with uv', name: 'uv', cmd: 'uv', args: ['tool', 'install', 'netlab-ui'] });
  const prompt = installers.length
    ? 'netlab-ui was not found. Install it on the workspace host?'
    : 'netlab-ui was not found (and neither pipx nor uv is on PATH). Configure netlab-ui.executable on the workspace host?';
  const choice = await vscode.window.showInformationMessage(
    prompt, { modal: true }, ...installers.map(item => item.label), 'Configure executable',
  );
  if (choice === 'Configure executable') {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'netlab-ui.executable');
  }
  const picked = installers.find(item => item.label === choice);
  if (!picked || signal.aborted) return undefined;

  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Installing netlab-ui with ${picked.name}…`, cancellable: true },
    async (_progress, token) => {
      const cancel = new AbortController();
      const sub = token.onCancellationRequested(() => cancel.abort());
      try {
        await run(picked.cmd, picked.args, {
          cwd: os.homedir(),
          signal: AbortSignal.any([signal, cancel.signal]),
        });
      } finally {
        sub.dispose();
      }
    },
  );
  try {
    return await startServer(executable, folders, signal);
  } catch (error) {
    if (!isNotFound(error)) throw error;
    return startServer(local, folders, signal);
  }
}
