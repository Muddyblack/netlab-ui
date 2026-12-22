import path from 'node:path';

/** How the sidebar stands in for a session id: the lab, which the canvas opens its own session for. */
const FORWARDED_SESSION_PREFIX = 'netlab-ui-lab:';

/** What the extension sends for a lab action on a topology file: the lab, standing in for a session. */
export function labSessionArg(yamlPath: string): string {
  const labName = labTitle(yamlPath);
  return FORWARDED_SESSION_PREFIX + JSON.stringify({ topologyId: `standalone:local::${yamlPath}`, labName, yamlPath, source: 'standalone' });
}

function yamlPathOf(value: unknown): string | undefined {
  if (typeof value === 'string' && value.startsWith(FORWARDED_SESSION_PREFIX)) {
    try {
      return yamlPathOf(JSON.parse(value.slice(FORWARDED_SESSION_PREFIX.length)));
    } catch {
      return undefined;
    }
  }
  if (value && typeof value === 'object') {
    const yamlPath = (value as { yamlPath?: unknown; topologyRef?: { yamlPath?: unknown } }).yamlPath
      ?? (value as { topologyRef?: { yamlPath?: unknown } }).topologyRef?.yamlPath;
    return typeof yamlPath === 'string' && yamlPath ? yamlPath : undefined;
  }
  return undefined;
}

/** The lab an explorer action is about (its tab runs it), or undefined for one about no lab. */
export function labOfAction(message: { args?: unknown }): string | undefined {
  const args = Array.isArray(message.args) ? message.args : [];
  for (const arg of args) {
    const found = yamlPathOf(arg);
    if (found) return found;
  }
  return undefined;
}

/** A lab's tab title: its folder for the usual `topology.yml`, else the file name without extension. */
export function labTitle(yamlPath: string): string {
  const base = path.basename(yamlPath);
  if (/^topology\.ya?ml$/i.test(base)) return path.basename(path.dirname(yamlPath)) || base;
  return base.replace(/\.ya?ml$/i, '');
}

/** The folders a lab's server covers: the workspace when the lab is in it, else the lab's own folder. */
export function foldersForLab(yamlPath: string, workspaceFolders: string[]): string[] {
  const inside = workspaceFolders.some(folder => {
    const rel = path.relative(folder, yamlPath);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  });
  return inside ? workspaceFolders : [path.dirname(yamlPath)];
}
