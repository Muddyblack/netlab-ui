import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import * as vscode from 'vscode';

import { withTomlTable } from '../helpers/index.ts';
import type { NetlabServer } from '../types/netlab.ts';

const run = promisify(execFile);

/** Not `netlab`: that name may be the user's own entry. */
const SERVER_NAME = 'netlab-ui';
const SETTING = 'connectAgentPanels';
const CLAUDE = 'anthropic.claude-code';
const CODEX = 'openai.chatgpt';

interface McpServer { url: string; authHeader: string }

async function mcpServer(server: NetlabServer): Promise<McpServer | undefined> {
  const response = await fetch(server.origin + '/api/assistant/capabilities', { headers: { Authorization: 'Bearer ' + server.token } });
  if (!response.ok) return undefined;
  const { mcp } = await response.json() as { mcp?: { authHeader?: string } };
  return mcp?.authHeader ? { url: server.origin + '/mcp', authHeader: mcp.authHeader } : undefined;
}

/** Claude Code keeps servers per project, in the user's own config (scope `local`), through its CLI. */
async function setClaude(extension: vscode.Extension<unknown>, folders: string[], mcp: McpServer | null): Promise<void> {
  const binary = path.join(extension.extensionPath, 'resources', 'native-binary', process.platform === 'win32' ? 'claude.exe' : 'claude');
  for (const cwd of folders) {
    const options = { cwd, timeout: 20000 };
    // Fails when there is none yet.
    await run(binary, ['mcp', 'remove', '--scope', 'local', SERVER_NAME], options).catch(() => undefined);
    if (mcp) {
      await run(binary, ['mcp', 'add', '--scope', 'local', '--transport', 'http', SERVER_NAME, mcp.url, '--header', 'Authorization: ' + mcp.authHeader], options);
    }
  }
}

/** Codex's CLI cannot add a server with a header, so this edits that one table of its config. */
export async function setCodex(mcp: McpServer | null, home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')): Promise<void> {
  const link = path.join(home, 'config.toml');
  // The config can be a link into a dotfiles folder: replace the file, not the link.
  const file = await fs.realpath(link).catch(() => link);
  const text = await fs.readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  const next = withTomlTable(text, `mcp_servers.${SERVER_NAME}`, mcp && [
    `url = ${JSON.stringify(mcp.url)}`,
    `http_headers = { Authorization = ${JSON.stringify(mcp.authHeader)} }`,
  ]);
  if (next === text || (!text && !mcp)) return;
  await fs.mkdir(home, { recursive: true });
  // Written next to it and renamed, so Codex never reads half a file.
  const temporary = `${file}.netlab-ui-${process.pid}`;
  await fs.writeFile(temporary, next, { mode: 0o600 });
  await fs.rename(temporary, file);
}

/**
 * Connects the Claude Code and Codex extensions, whose panels only know the MCP
 * servers in their own config, to the workspace's labs. The address and token
 * change with every start, so the entry is rewritten then and removed at the end.
 */
export class AgentPanels {
  private connected: string[] | undefined;

  /** Asks the first time: it changes the settings of other tools. */
  async connect(server: NetlabServer, folders: string[]): Promise<void> {
    if (!vscode.extensions.getExtension(CLAUDE) && !vscode.extensions.getExtension(CODEX)) return;
    const config = vscode.workspace.getConfiguration('netlab-ui');
    let choice = config.get<string>(SETTING);
    if (choice === 'ask') {
      const answer = await vscode.window.showInformationMessage(
        'Connect the Claude Code and Codex panels to your netlab labs? This adds a “netlab-ui” MCP server to their settings while VS Code is open.',
        'Connect', 'Never',
      );
      if (!answer) return;
      choice = answer === 'Connect' ? 'on' : 'off';
      await config.update(SETTING, choice, vscode.ConfigurationTarget.Global);
    }
    if (choice !== 'on') return;
    const mcp = await mcpServer(server);
    if (!mcp) return;
    this.connected = folders;
    await this.apply(folders, mcp);
  }

  async disconnect(): Promise<void> {
    const folders = this.connected;
    this.connected = undefined;
    if (folders) await this.apply(folders, null);
  }

  private async apply(folders: string[], mcp: McpServer | null): Promise<void> {
    const claude = vscode.extensions.getExtension(CLAUDE);
    const jobs = [
      claude && { name: 'Claude Code', job: setClaude(claude, folders, mcp) },
      vscode.extensions.getExtension(CODEX) && { name: 'Codex', job: setCodex(mcp) },
    ].filter(entry => entry !== undefined);
    await Promise.all(jobs.map(({ name, job }) => job.catch((error: Error) => {
      // execFile puts the whole command, token included, in the message.
      const reason = (error as { stderr?: string }).stderr?.trim().split('\n').at(-1) || (error as NodeJS.ErrnoException).code || 'failed';
      if (mcp) void vscode.window.showWarningMessage(`netlab-ui: could not connect ${name} (${reason}).`);
    })));
  }
}
