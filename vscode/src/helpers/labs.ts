import type { GroupedLabs, Lab, LabFile, LabInstance, LabNode, NetlabServer } from '../types/netlab.ts';

function trimSlash(p: string): string {
  return p.length > 1 ? p.replace(/\/+$/, '') : p;
}

function parentDir(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx > 0 ? p.slice(0, idx) : '/';
}

export function runningLabTopologyPath(info: LabInstance): string | null {
  if (info.path) return info.path;
  if (info.dir && info.topology) {
    return info.topology.startsWith('/') ? info.topology : `${trimSlash(info.dir)}/${info.topology}`;
  }
  return null;
}

/** By topology file, then the file's own directory: never a directory prefix. */
export function runningLabMatches(info: LabInstance, yamlPath: string, labName?: string): boolean {
  if (yamlPath) {
    const exact = runningLabTopologyPath(info);
    if (exact) return exact === yamlPath;
    if (info.dir) return trimSlash(info.dir) === parentDir(yamlPath);
  }
  return Boolean(labName && info.name && info.name === labName && !info.dir && !info.path);
}

export function runningInstances(status: unknown): LabInstance[] {
  if (!status || typeof status !== 'object') return [];
  if (Array.isArray((status as { labs?: unknown }).labs)) return (status as { labs: LabInstance[] }).labs;
  if (Array.isArray(status)) return status as LabInstance[];
  return Object.entries(status)
    .filter(([, value]) => value && typeof value === 'object')
    .map(([name, value]) => ({ name, ...(value as LabInstance) }));
}

function extractNodes(info: LabInstance, labDir: string, labPath: string): LabNode[] {
  const nodes = info && typeof info.nodes === 'object' ? info.nodes : null;
  if (!nodes) return [];
  return Object.entries(nodes)
    .filter((entry): entry is [string, NonNullable<(typeof entry)[1]>] => Boolean(entry[1]) && typeof entry[1] === 'object')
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

export function groupLabs(files: unknown, status: unknown): GroupedLabs {
  const list: LabFile[] = Array.isArray(files) ? files : [];
  const instances = runningInstances(status);
  const running: Lab[] = [];
  const undeployed: Lab[] = [];

  for (const file of list) {
    const match = instances.find(info => runningLabMatches(info, file.path, file.labName));
    const labDir = match?.dir || parentDir(file.path);
    const entry: Lab = {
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
    const label = info.name || (topo ? topo.split('/').pop() : info.dir ? info.dir.split('/').pop() : '') || '';
    if (!label) continue;
    const already = running.some(item => runningLabMatches(info, item.path, item.label));
    if (!already) {
      const path = topo || (info.dir ? `${trimSlash(info.dir)}/topology.yml` : '');
      const dir = info.dir || (path ? parentDir(path) : '');
      running.push({
        label,
        path,
        dir,
        filename: info.topology || (path ? path.split('/').pop() || '' : ''),
        workspace: '',
        outsideWorkspace: true,
        running: true,
        status: info.status || 'running',
        nodes: extractNodes(info, dir, path),
      });
    }
  }

  const byLabel = (a: Lab, b: Lab) => a.label.localeCompare(b.label);
  running.sort(byLabel);
  undeployed.sort(byLabel);
  return { running, undeployed };
}

type FetchLike = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status?: number; json(): Promise<unknown> }>;

async function fetchJson(server: Pick<NetlabServer, 'origin' | 'token'>, pathname: string, fetchImpl: FetchLike): Promise<unknown> {
  const res = await fetchImpl(`${server.origin}${pathname}`, {
    headers: { Authorization: `Bearer ${server.token}` },
  });
  if (!res.ok) throw new Error(`${pathname} failed with ${res.status}`);
  return res.json();
}

export async function fetchLabs(server: Pick<NetlabServer, 'origin' | 'token'>, fetchImpl: FetchLike = fetch): Promise<GroupedLabs> {
  const [files, status] = await Promise.all([
    fetchJson(server, '/api/lab/files', fetchImpl),
    fetchJson(server, '/api/lab/status', fetchImpl).catch(() => ({})),
  ]);
  return groupLabs(files, status);
}
