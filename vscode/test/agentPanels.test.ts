import assert from 'node:assert/strict';
import test from 'node:test';

import { withTomlTable } from '../src/helpers/index.ts';

const config = `# mine
model = "x"

[mcp_servers.docs]
url = "http://d"   # keep

[mcp_servers.netlab-ui]
url = "http://old"
http_headers = { Authorization = "Bearer old" }

[projects."/w"]
trust_level = "trusted"
`;

test('only our table of the user\'s config changes', () => {
  const next = withTomlTable(config, 'mcp_servers.netlab-ui', ['url = "http://new"']);
  assert.ok(next.endsWith('\n\n[mcp_servers.netlab-ui]\nurl = "http://new"\n'));
  assert.ok(!next.includes('old'));
  for (const kept of ['# mine', 'model = "x"', 'url = "http://d"   # keep', '[projects."/w"]\ntrust_level = "trusted"']) {
    assert.ok(next.includes(kept), kept);
  }
});

test('adding and removing our table gives the config back', () => {
  const mine = 'model = "x"\n\n[mcp_servers.netlab]\nurl = "http://mine"\n';
  const added = withTomlTable(mine, 'mcp_servers.netlab-ui', ['url = "http://a"']);
  assert.equal(withTomlTable(added, 'mcp_servers.netlab-ui', null), mine);
  assert.equal(withTomlTable('', 'mcp_servers.netlab-ui', null), '');
});
