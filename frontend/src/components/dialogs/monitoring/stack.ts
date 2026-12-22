import { type MonitoringState } from "../../../api/client";

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function stackStatus(state: MonitoringState): {
  label: string;
  color: "success" | "warning" | "default" | "error";
} {
  if (!state.enabled)
    return { label: state.rendered ? "Off — stops on next deploy" : "Off", color: "default" };
  if (!state.labDeployed) return { label: "Starts when the lab is deployed", color: "default" };
  if (!state.rendered) return { label: "Starts on the next deploy", color: "warning" };
  const running = Object.values(state.running);
  if (running.length && running.every(Boolean)) return { label: "Running", color: "success" };
  if (running.some(Boolean)) return { label: "Partly running", color: "warning" };
  return { label: "Stopped", color: "error" };
}
