import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { startServer } from '../src/services/server.ts';

async function fake(t, source) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'launcher test '));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const bin = path.join(dir, 'netlab-ui');
  await fs.writeFile(bin, '#!/usr/bin/env node\n' + source, { mode: 0o700 });
  return bin;
}

test('launches on loopback with isolated roots, authenticates and stops on close', async t => {
  const bin = await fake(t, `
    const [command, hostFlag, host, portFlag, port] = process.argv.slice(2);
    require('node:assert').deepStrictEqual([command, hostFlag, host, portFlag],
      ['serve', '--host', '127.0.0.1', '--port']);
    const { NETLAB_UI_TOKEN, NETLAB_WORKSPACE_CONFIG, NETLAB_UI_EXIT_ON_STDIN_EOF } = process.env;
    require('node:assert').strictEqual(NETLAB_UI_EXIT_ON_STDIN_EOF, '1');
    require('node:http').createServer((req, res) => {
      if (req.url !== '/api/user-state' || req.headers.authorization !== 'Bearer ' + NETLAB_UI_TOKEN) {
        res.writeHead(401).end();
      } else {
        res.end(NETLAB_WORKSPACE_CONFIG);
      }
    }).listen(Number(port), host);
  `);
  const folders = ['/lab one', '/lab-two'];
  const controller = new AbortController();
  t.after(() => controller.abort());
  const { origin, token, closed } = await startServer(bin, folders, controller.signal);
  assert.match(token, /^[a-f0-9]{64}$/);
  const url = origin + '/api/user-state';
  const response = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
  const registry = await response.text();
  assert.deepEqual(JSON.parse(await fs.readFile(registry, 'utf8')), { workspaces: folders });
  controller.abort();
  await closed;
  await assert.rejects(fetch(url));
});

test('missing executable can trigger the pipx fallback', async () => {
  await assert.rejects(startServer('/missing/netlab-ui', [], new AbortController().signal), { code: 'ENOENT' });
});

test('startup failures redact the token', async t => {
  const bin = await fake(t, 'console.error(process.env.NETLAB_UI_TOKEN); process.exit(1);');
  await assert.rejects(startServer(bin, [], new AbortController().signal), /exited \(1\).*\[redacted\]/);
});

test('rejects a server that ignores the token', async t => {
  const bin = await fake(t, `
    require('node:http').createServer((req, res) => res.end('public'))
      .listen(Number(process.argv.at(-1)), '127.0.0.1');
  `);
  await assert.rejects(startServer(bin, [], new AbortController().signal), /sign-in failed/);
});
