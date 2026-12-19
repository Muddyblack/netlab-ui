'use strict';

function trimSlash(p) {
  return p.length > 1 ? p.replace(/\/+$/, '') : p;
}

function parentDir(p) {
  const idx = p.lastIndexOf('/');
  return idx > 0 ? p.slice(0, idx) : '/';
}

function runningLabTopologyPath(info) {
  if (info.path) return info.path;
  if (info.dir && info.topology) {
    return info.topology.startsWith('/') ? info.topology : `${trimSlash(info.dir)}/${info.topology}`;
  }
  return null;
}

function runningLabMatches(info, yamlPath, labName) {
  if (yamlPath) {
    const exact = runningLabTopologyPath(info);
    if (exact) return exact === yamlPath;
    if (info.dir) return trimSlash(info.dir) === parentDir(yamlPath);
  }
  return Boolean(labName && info.name && info.name === labName && !info.dir && !info.path);
}

function runningInstances(status) {
  if (!status || typeof status !== 'object') return [];
  if (Array.isArray(status.labs)) return status.labs;
  if (Array.isArray(status)) return status;
  return Object.entries(status)
    .filter(([, value]) => value && typeof value === 'object')
    .map(([name, value]) => ({ name, ...value }));
}

function extractNodes(info, labDir, labPath) {
  const nodes = info && typeof info.nodes === 'object' ? info.nodes : null;
  if (!nodes) return [];
  return Object.entries(nodes)
    .filter(([, meta]) => meta && typeof meta === 'object')
    .map(([name, meta]) => ({
      name,
      status: meta.status || 'unknown',
      device: meta.device || '',
      provider: meta.provider || '',
      labDir: labDir || '',
      labPath: labPath || '',
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function groupLabs(files, status) {
  const list = Array.isArray(files) ? files : [];
  const instances = runningInstances(status);
  const running = [];
  const undeployed = [];

  for (const file of list) {
    const match = instances.find(info => runningLabMatches(info, file.path, file.labName));
    const labDir = match?.dir || parentDir(file.path);
    const entry = {
      label: file.labName || file.filename || file.path,
      path: file.path,
      dir: labDir,
      filename: file.filename || '',
      workspace: file.workspace || '',
      running: Boolean(match) || file.deploymentState === 'deployed',
      status: match?.status || (file.deploymentState === 'deployed' ? 'running' : 'undeployed'),
      nodes: match ? extractNodes(match, labDir, file.path) : [],
    };
    if (entry.running) running.push(entry);
    else undeployed.push(entry);
  }

  // Include running labs discovered by netlab outside the workspace folders.
  for (const info of instances) {
    const topo = runningLabTopologyPath(info);
    const label = info.name || (topo ? topo.split('/').pop() : info.dir ? info.dir.split('/').pop() : '');
    if (!label) continue;
    const already = running.some(item => runningLabMatches(info, item.path, item.label));
    if (!already) {
      const path = topo || (info.dir ? `${trimSlash(info.dir)}/topology.yml` : '');
      const dir = info.dir || (path ? parentDir(path) : '');
      running.push({
        label,
        path,
        dir,
        filename: info.topology || (path ? path.split('/').pop() : ''),
        workspace: '',
        outsideWorkspace: true,
        running: true,
        status: info.status || 'running',
        nodes: extractNodes(info, dir, path),
      });
    }
  }

  const byLabel = (a, b) => a.label.localeCompare(b.label);
  running.sort(byLabel);
  undeployed.sort(byLabel);
  return { running, undeployed };
}

async function fetchJson(server, pathname, fetchImpl = fetch) {
  const res = await fetchImpl(`${server.origin}${pathname}`, {
    headers: { Authorization: `Bearer ${server.token}` },
  });
  if (!res.ok) throw new Error(`${pathname} failed with ${res.status}`);
  return res.json();
}

async function fetchLabs(server, fetchImpl = fetch) {
  const [files, status] = await Promise.all([
    fetchJson(server, '/api/lab/files', fetchImpl),
    fetchJson(server, '/api/lab/status', fetchImpl).catch(() => ({})),
  ]);
  return groupLabs(files, status);
}

function filterLabs(grouped, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return grouped;
  const keep = lab => [lab.label, lab.filename, lab.path, lab.workspace]
    .some(value => value && String(value).toLowerCase().includes(needle));
  return {
    running: grouped.running.filter(keep),
    undeployed: grouped.undeployed.filter(keep),
  };
}

module.exports = {
  runningLabTopologyPath,
  runningLabMatches,
  runningInstances,
  groupLabs,
  filterLabs,
  fetchLabs,
};
