import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchLabs, groupLabs, runningLabMatches } from '../src/helpers/index.ts';

test('runningLabMatches matches exact topology path or own directory, never prefix', () => {
  const info = { name: 'fabric', dir: '/labs/fabric', topology: 'topology.yml' };
  assert.equal(runningLabMatches(info, '/labs/fabric/topology.yml', 'fabric'), true);
  assert.equal(runningLabMatches(info, '/labs/fabric/other.yml', 'other'), false);
  assert.equal(runningLabMatches({ dir: '/labs/fabric' }, '/labs/fabric/topology.yml', 'fabric'), true);
  assert.equal(runningLabMatches({ dir: '/labs/fabric' }, '/labs/fabric/sub/topology.yml', 'sub'), false);
  assert.equal(runningLabMatches({ name: 'fabric' }, '/labs/other/topology.yml', 'fabric'), true);
});

test('groupLabs splits running and undeployed and includes outside-workspace labs', () => {
  const files = [
    { labName: 'b-lab', path: '/labs/b/topology.yml', filename: 'topology.yml', deploymentState: 'undeployed' },
    { labName: 'a-lab', path: '/labs/a/topology.yml', filename: 'topology.yml', deploymentState: 'undeployed' },
  ];
  const status = {
    'a-lab': {
      dir: '/labs/a',
      topology: 'topology.yml',
      status: 'running',
      nodes: {
        s1: { device: 'frr', provider: 'clab', status: 'running' },
        l1: { device: 'frr', provider: 'clab', status: 'exited' },
      },
    },
    outside: { dir: '/other/outside', topology: 'topology.yml', status: 'running' },
    notopo: { name: 'ffff', dir: '/tmp/ffff', status: 'running' },
  };
  const grouped = groupLabs(files, status);
  assert.deepEqual(grouped.running.map(l => l.label), ['a-lab', 'ffff', 'outside']);
  assert.deepEqual(grouped.running.find(l => l.label === 'a-lab').nodes.map(n => `${n.name}:${n.status}`), ['l1:exited', 's1:running']);
  assert.equal(grouped.running.find(l => l.label === 'ffff').outsideWorkspace, true);
  assert.deepEqual(grouped.undeployed.map(l => l.label), ['b-lab']);
});

test('fetchLabs sends bearer token and groups response', async () => {
  const seen = [];
  const fakeFetch = async (url, init) => {
    seen.push({ url, auth: init?.headers?.Authorization });
    if (url.endsWith('/api/lab/files')) {
      return { ok: true, json: async () => [{ labName: 'fabric', path: '/w/fabric/topology.yml', filename: 'topology.yml', deploymentState: 'undeployed' }] };
    }
    return { ok: true, json: async () => ({}) };
  };
  const grouped = await fetchLabs({ origin: 'http://127.0.0.1:8123', token: 'secret' }, fakeFetch);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].auth, 'Bearer secret');
  assert.equal(grouped.undeployed[0].label, 'fabric');
});
