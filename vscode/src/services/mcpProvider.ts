import type * as vscodeTypes from 'vscode';

import type { NetlabServer } from '../types/netlab.ts';

/** The parts of the `vscode` module the provider uses (injected for tests). */
export type McpVscode = Pick<typeof vscodeTypes, 'EventEmitter' | 'McpHttpServerDefinition' | 'Uri'>;

export interface NetlabMcpProvider extends vscodeTypes.McpServerDefinitionProvider<vscodeTypes.McpHttpServerDefinition> {
  /** Register a started server's MCP endpoint, if its assistant is enabled. */
  add(server: Pick<NetlabServer, 'origin' | 'token'>, name: string, signal: AbortSignal): Promise<boolean>;
  dispose(): void;
}

// The workspace extension host and the MCP server run on the same machine.
// Only the browser iframe needs a forwarded URL.
export function createMcpProvider(vscode: McpVscode): NetlabMcpProvider {
  const changed = new vscode.EventEmitter<void>();
  const servers = new Map<string, { label: string; uri: vscodeTypes.Uri; authHeader: string }>();

  return {
    onDidChangeMcpServerDefinitions: changed.event,
    provideMcpServerDefinitions() {
      return Array.from(servers.values(), ({ label, uri }) => new vscode.McpHttpServerDefinition(label, uri));
    },
    resolveMcpServerDefinition(definition) {
      // VS Code can cache discovery results. Only resolve the current
      // loopback endpoint for this panel.
      const server = servers.get(definition.label);
      if (!server || server.uri.toString() !== definition.uri.toString()) return undefined;
      return new vscode.McpHttpServerDefinition(server.label, server.uri, {
        Authorization: server.authHeader,
      });
    },
    async add({ origin, token }, name, signal) {
      const response = await fetch(origin + '/api/assistant/capabilities', {
        headers: { Authorization: 'Bearer ' + token },
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      });
      if (response.status === 404) return false;
      if (!response.ok) throw new Error('Cannot read netlab-ui assistant capabilities.');
      const { enabled, mcp } = await response.json() as { enabled?: boolean; mcp?: { authHeader?: string } };
      if (signal.aborted || !enabled || !mcp?.authHeader) return false;

      // Pin the destination to the process we launched. The capabilities URL
      // may be a public address configured for other MCP clients.
      const uri = vscode.Uri.parse(origin + '/mcp');
      const label = 'netlab-ui · ' + name + ' (' + new URL(origin).port + ')';
      servers.set(label, { label, uri, authHeader: mcp.authHeader });
      signal.addEventListener('abort', () => {
        servers.delete(label);
        changed.fire();
      }, { once: true });
      changed.fire();
      return true;
    },
    dispose() {
      servers.clear();
      changed.dispose();
    },
  };
}
