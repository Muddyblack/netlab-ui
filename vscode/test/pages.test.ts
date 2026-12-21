import assert from 'node:assert/strict';
import test from 'node:test';

import { ownHost, sharedHost } from '../src/helpers/index.ts';
import { Preferences } from '../src/services/preferences.ts';

test('each page gets its own loopback host, the same one every time', () => {
  const a = new URL(ownHost('http://127.0.0.1:8123/', '/w/a/topology.yml'));
  const b = new URL(ownHost('http://127.0.0.1:8123/', '/w/b/topology.yml'));
  assert.match(a.host, /^p[0-9a-f]{12}\.localhost:8123$/);
  assert.notEqual(a.host, b.host);
  assert.equal(ownHost('http://localhost:8123/', '/w/a/topology.yml'), a.href);
});

test('forwarded addresses that are not loopback stay as they are', () => {
  assert.equal(ownHost('https://abc-8123.devtunnels.ms/', 'x'), 'https://abc-8123.devtunnels.ms/');
});

test('links that leave VS Code use an address every program resolves', () => {
  assert.equal(sharedHost('http://p0123456789ab.localhost:3000/d/x?y=1'), 'http://127.0.0.1:3000/d/x?y=1');
  assert.equal(sharedHost('https://netlab.tools/'), 'https://netlab.tools/');
});

test('preferences are kept, removed and bounded', () => {
  const state = new Map<string, unknown>();
  const prefs = new Preferences({
    get: ((key: string) => state.get(key)) as never,
    update: async (key, value) => void state.set(key, value),
  });
  prefs.save('hint', '1');
  prefs.save('big', 'x'.repeat(20000));
  prefs.save('bad', { a: 1 });
  prefs.save(5, 'x');
  assert.deepEqual(prefs.all(), { hint: '1' });
  prefs.save('hint', null);
  assert.deepEqual(prefs.all(), {});
});
