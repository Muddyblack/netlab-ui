/** A netlab-ui backend started by this extension. */
export interface NetlabServer {
  origin: string;
  token: string;
  /** Resolves when the process exits, with the reason. */
  closed: Promise<Error | undefined>;
}

/** A topology file, as `GET /api/lab/files` lists it. */
export interface LabFile {
  path: string;
  filename?: string;
  labName?: string;
  workspace?: string;
  deploymentState?: string;
}

/** One lab instance, as `GET /api/lab/status` reports it. */
export interface LabInstance {
  name?: string;
  dir?: string;
  path?: string;
  topology?: string;
  status?: string;
  nodes?: Record<string, { status?: string; device?: string; provider?: string } | null>;
}

export interface LabNode {
  name: string;
  status: string;
  device: string;
  provider: string;
  labDir: string;
  labPath: string;
}

export interface Lab {
  label: string;
  path: string;
  dir: string;
  filename: string;
  workspace: string;
  running: boolean;
  status: string;
  nodes: LabNode[];
  /** Running, but its topology is in none of the workspace folders. */
  outsideWorkspace?: boolean;
}

export interface GroupedLabs {
  running: Lab[];
  undeployed: Lab[];
}
