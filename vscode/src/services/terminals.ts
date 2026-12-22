import * as vscode from 'vscode';

import type { NetlabServer } from '../types/netlab.ts';

/** `POST /api/shell/spec`: what to run, decided by netlab-ui. */
interface TerminalSpec {
  name: string;
  cwd: string;
  argv: string[];
  env: Record<string, string>;
  notes: string[];
}

/** What a page may ask for. It names a node or an agent, never a command: netlab-ui makes that. */
function requestBody(message: Record<string, unknown>): string {
  const { sessionId, kind, target, mcp, yolo } = message;
  return JSON.stringify({ sessionId, kind, target, mcp: mcp !== false, yolo: yolo === true });
}

/** Run a node shell, an AI agent or a plain shell in VS Code's own terminal, in the lab's folder. */
export async function openTerminal(server: NetlabServer, message: Record<string, unknown>): Promise<void> {
  const response = await fetch(`${server.origin}/api/shell/spec`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${server.token}`, 'Content-Type': 'application/json' },
    body: requestBody(message),
  });
  const reply = await response.json() as TerminalSpec & { detail?: unknown };
  if (!response.ok) {
    throw new Error(typeof reply.detail === 'string' ? reply.detail : `Could not open a terminal (${response.status}).`);
  }
  const [shellPath, ...shellArgs] = reply.argv;
  vscode.window.createTerminal({
    name: reply.name,
    cwd: reply.cwd,
    env: reply.env,
    ...(shellPath ? { shellPath, shellArgs } : {}),
    ...(reply.notes.length ? { message: reply.notes.join('\r\n') } : {}),
    iconPath: new vscode.ThemeIcon(message.kind === 'agent' ? 'sparkle' : 'terminal'),
  }).show();
}
