/** A netlab-ui backend started by this extension. */
export interface NetlabServer {
  origin: string;
  token: string;
  /** Resolves when the process exits, with the reason. */
  closed: Promise<Error | undefined>;
}

/** One lab instance, as `GET /api/lab/status` reports it. */
export interface LabInstance {
  name?: string;
  dir?: string;
  path?: string;
  topology?: string;
  status?: string;
}
