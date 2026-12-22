import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { createMcpProvider, type McpVscode } from '../src/services/mcpProvider.ts';

const vscode = {
  EventEmitter: class extends EventEmitter {
    event = listener => this.on('change', listener);
    fire() { this.emit('change'); }
    dispose() { this.removeAllListeners(); }
  },
  Uri: { parse: value => new URL(value) },
  McpHttpServerDefinition: class {
    constructor(label, uri, headers = {}) {
      Object.assign(this, { label, uri, headers });
    }
  }
};

test('discovery keeps MCP tokens private, resolves the correct panel and removes closed panels', async t => {
  const provider = createMcpProvider(vscode as unknown as McpVscode) as any;
  t.after(() => provider.dispose());
  let changes = 0;
  provider.onDidChangeMcpServerDefinitions(() => changes++);
  t.mock.method(global, 'fetch', async (url, options) => {
    const port = new URL(url).port;
    assert.equal(options.headers.Authorization, 'Bearer ui-' + port);
    assert.equal(options.redirect, 'error');
    return Response.json({
      enabled: true,
      mcp: { url: 'https://other.invalid/mcp', authHeader: 'Bearer mcp-' + port }
    });
  });
  const a = new AbortController();
  const b = new AbortController();
  for (const [port, controller] of [[8101, a], [8102, b]] as const) {
    await provider.add({ origin: 'http://127.0.0.1:' + port, token: 'ui-' + port }, 'labs', controller.signal);
  }
  const [first, second] = provider.provideMcpServerDefinitions();
  assert.notEqual(first.label, second.label);
  assert.deepEqual(first.headers, {});
  const resolved = provider.resolveMcpServerDefinition(first);
  assert.equal(resolved.headers.Authorization, 'Bearer mcp-8101');
  assert.equal(resolved.uri.href, 'http://127.0.0.1:8101/mcp');
  assert.equal(provider.resolveMcpServerDefinition({ ...first, uri: second.uri }), undefined);
  a.abort();
  assert.equal(provider.resolveMcpServerDefinition(first), undefined);
  assert.equal(provider.resolveMcpServerDefinition(second).headers.Authorization, 'Bearer mcp-8102');
  b.abort();
  assert.deepEqual(provider.provideMcpServerDefinitions(), []);
  assert.equal(changes, 4);
});

test('a disabled backend leaves the editor available without a chat server', async t => {
  const provider = createMcpProvider(vscode as unknown as McpVscode) as any;
  t.after(() => provider.dispose());
  t.mock.method(global, 'fetch', async () => new Response(null, { status: 404 }));
  const server = { origin: 'http://127.0.0.1:8101', token: 'ui' };
  assert.equal(await provider.add(server, 'labs', new AbortController().signal), false);
  assert.deepEqual(provider.provideMcpServerDefinitions(), []);
});
