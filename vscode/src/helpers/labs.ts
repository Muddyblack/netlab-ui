import type { LabInstance, NetlabServer } from '../types/netlab.ts';

/** The lab instances in a `GET /api/lab/status` reply, whichever shape it has. */
export function runningInstances(status: unknown): LabInstance[] {
  if (!status || typeof status !== 'object') return [];
  if (Array.isArray((status as { labs?: unknown }).labs)) return (status as { labs: LabInstance[] }).labs;
  if (Array.isArray(status)) return status as LabInstance[];
  return Object.entries(status)
    .filter(([, value]) => value && typeof value === 'object')
    .map(([name, value]) => ({ name, ...(value as LabInstance) }));
}

type FetchLike = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status?: number; json(): Promise<unknown> }>;

/** How many labs netlab has running (each instance netlab reports, deployed or failed). */
export async function fetchRunningLabCount(server: Pick<NetlabServer, 'origin' | 'token'>, fetchImpl: FetchLike = fetch): Promise<number> {
  const res = await fetchImpl(`${server.origin}/api/lab/status`, {
    headers: { Authorization: `Bearer ${server.token}` },
  });
  if (!res.ok) throw new Error(`/api/lab/status failed with ${res.status}`);
  return runningInstances(await res.json()).length;
}
