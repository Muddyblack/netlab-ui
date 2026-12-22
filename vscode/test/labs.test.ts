import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchRunningLabCount, foldersForLab, labOfAction, labSessionArg, labTitle, runningInstances } from '../src/helpers/index.ts';

test('runningInstances reads every status shape', () => {
  assert.deepEqual(runningInstances({ labs: [{ name: 'a' }] }).map(l => l.name), ['a']);
  assert.deepEqual(runningInstances([{ name: 'b' }]).map(l => l.name), ['b']);
  assert.deepEqual(runningInstances({ default: { dir: '/x' }, junk: 1 }).map(l => l.name), ['default']);
  assert.deepEqual(runningInstances(null), []);
});

test('fetchRunningLabCount sends the token and counts instances, not workspace files', async () => {
  const seen: string[] = [];
  const fakeFetch = async (url: string, init?: { headers?: Record<string, string> }) => {
    seen.push(`${url} ${init?.headers?.Authorization}`);
    return { ok: true, json: async () => ({ default: { dir: '/home/u/labs', name: 'ffff' } }) };
  };
  assert.equal(await fetchRunningLabCount({ origin: 'http://127.0.0.1:8123', token: 'secret' }, fakeFetch), 1);
  assert.deepEqual(seen, ['http://127.0.0.1:8123/api/lab/status Bearer secret']);
});

test('labOfAction finds the lab in a ref, a node item or a forwarded session', () => {
  const ref = { yamlPath: '/w/fabric/topology.yml', labName: 'fabric' };
  assert.equal(labOfAction({ args: [ref] }), '/w/fabric/topology.yml');
  assert.equal(labOfAction({ args: ['netlab-ui-lab:' + JSON.stringify(ref)] }), '/w/fabric/topology.yml');
  assert.equal(labOfAction({ args: ['r1', 'start', ref] }), '/w/fabric/topology.yml');
  assert.equal(labOfAction({ args: [{ topologyRef: ref }] }), '/w/fabric/topology.yml');
  assert.equal(labOfAction({ args: [] }), undefined);
  assert.equal(labOfAction({ args: ['netlab-ui-lab:{bad'] }), undefined);
});

test('labTitle names a lab after its folder for topology.yml', () => {
  assert.equal(labTitle('/w/fabric/topology.yml'), 'fabric');
  assert.equal(labTitle('/w/STP/examples/08-stp-port-type.yml'), '08-stp-port-type');
});

test('foldersForLab shares the workspace server for labs inside it', () => {
  assert.deepEqual(foldersForLab('/w/a/topology.yml', ['/w', '/v']), ['/w', '/v']);
  assert.deepEqual(foldersForLab('/elsewhere/lab/topology.yml', ['/w']), ['/elsewhere/lab']);
  assert.deepEqual(foldersForLab('/w2/lab.yml', ['/w']), ['/w2']);
});

test('a lab action from a topology file routes to that lab', () => {
  const arg = labSessionArg('/w/STP/05-mstp.yml');
  assert.equal(labOfAction({ args: [arg] }), '/w/STP/05-mstp.yml');
  assert.equal(JSON.parse(arg.slice(arg.indexOf(':') + 1)).labName, '05-mstp');
});
