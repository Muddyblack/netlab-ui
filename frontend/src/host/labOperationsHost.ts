import {
  hostScriptOutcome,
  parseHostScriptDescription,
  parseHostScriptResponse,
  type ClabUiLabOperationsHost,
  type LabExecNodeResult,
  type LabHostScriptRequest,
  type LabHostScriptSource,
  type LabOperationSupport,
} from "@containerlab/clab-ui/host";

import { api, type ExecResult } from "../api/client";

const NETLAB_SUPPORT: LabOperationSupport = {
  execByLabel: false,
  snapshotSave: false,
  deployRestore: false,
  saveCopy: false,
  inspectDetails: false,
  hostScript: true,
};

async function postScriptJson<T>(
  safeFetch: typeof fetch,
  url: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const res = await safeFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null) as { detail?: unknown } | null)?.detail;
    throw new Error(typeof detail === "string" ? detail : `Script request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

function requireSessionId(getSessionId: () => string | null): string {
  const sessionId = getSessionId();
  if (!sessionId) throw new Error("No active lab session");
  return sessionId;
}

function unsupportedOperation(name: string): never {
  throw new Error(`${name} is not supported on netlab-ui; use netlab's own panel instead.`);
}

/** clab-ui wants a status per node; a device CLI only tells a failure by its answer. */
function toNodeResult(result: ExecResult): LabExecNodeResult {
  const stderr = result.timedOut ? `${result.stderr}\n[timed out]`.trimStart() : result.stderr;
  return { container: result.node, node: result.node, returnCode: result.exitCode || (result.failed ? 1 : 0), stdout: result.output, stderr };
}

export function createLabOperationsHost({
  safeFetch,
  baseUrl,
  getSessionId,
  onScriptOutput,
}: {
  safeFetch: typeof fetch;
  baseUrl: string;
  getSessionId: () => string | null;
  onScriptOutput?: (message: string, severity: "success" | "error" | "info") => void;
}): ClabUiLabOperationsHost {
  return {
    async support() {
      return NETLAB_SUPPORT;
    },
    async describeHostScript(source: LabHostScriptSource) {
      const sessionId = requireSessionId(getSessionId);
      const raw = await postScriptJson<unknown>(safeFetch, `${baseUrl}/api/lab/scripts/describe`, {
        sessionId,
        ...source,
      });
      return parseHostScriptDescription(raw);
    },
    async runHostScript(request: LabHostScriptRequest, options?: { signal?: AbortSignal }) {
      const sessionId = requireSessionId(getSessionId);
      try {
        const raw = await postScriptJson<unknown>(
          safeFetch,
          `${baseUrl}/api/lab/scripts/run`,
          { sessionId, ...request },
          options?.signal,
        );
        const result = parseHostScriptResponse(raw);
        if (request.outputTitle && result.cancelled !== true) {
          const outcome = hostScriptOutcome(result);
          const ok = !result.timedOut && result.exitCode === 0;
          const preview = (result.stdout || result.stderr).trim().split("\n")[0];
          const suffix = preview ? ` — ${preview.slice(0, 120)}` : "";
          onScriptOutput?.(`${request.outputTitle}: ${outcome}${suffix}`, ok ? "success" : "error");
        }
        return result;
      } catch (err) {
        if (options?.signal?.aborted) {
          return {
            exitCode: null,
            stdout: "",
            stderr: "",
            timedOut: false,
            cancelled: true,
            durationMs: 0,
          };
        }
        throw err;
      }
    },
    /** Lab guides' `exec=` blocks: like "Run a command on nodes", so `show …` goes to the device's CLI. */
    async exec({ command, nodeNames, labels }) {
      if (labels?.length) return unsupportedOperation("exec by label");
      const sessionId = requireSessionId(getSessionId);
      const nodes = nodeNames?.length ? nodeNames : ["all"];
      const results = new Map<string, LabExecNodeResult>();
      let order: string[] = [];
      await api.execOnNodes({ sessionId, nodes, command, mode: "auto" }, {
        onTargets: (targets) => { order = targets; },
        onResult: (result) => results.set(result.node, toNodeResult(result)),
      });
      return { results: order.flatMap((node) => results.get(node) ?? []) };
    },
    async saveSnapshots() {
      return unsupportedOperation("saveSnapshots");
    },
    async saveConfigs() {
      return unsupportedOperation("saveConfigs");
    },
    async inspectDetails() {
      return { containers: [] };
    },
    async hostInfo() {
      return undefined;
    },
    async nodeLocations() {
      return [];
    },
    async captureInterfaces() {
      return [];
    },
    async exportManifests() {
      return unsupportedOperation("exportManifests");
    },
    async validate() {
      return unsupportedOperation("validate");
    },
    async labSettings() {
      return undefined;
    },
    async saveLabSettings() {},
  };
}
