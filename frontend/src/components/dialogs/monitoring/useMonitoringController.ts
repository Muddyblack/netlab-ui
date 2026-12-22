import { useCallback, useEffect, useState } from "react";
import { type MonitoringOptionChange } from "../MonitoringOptions";
import { api, type MonitoringState, type MonitoringSummary } from "../../../api/client";
import { type MonitoringDialogRequest } from "../../../host/monitoringDialogStore";
import { errorText, stackStatus } from "./stack";

export type TabId = "health" | "faults" | "setup";

/** Everything the Monitoring dialog and the Monitoring side-panel tab share. */
export function useMonitoringController(sessionId: string | null, request: MonitoringDialogRequest | null) {
  const [state, setState] = useState<MonitoringState | null>(null);
  const [summary, setSummary] = useState<MonitoringSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("health");
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!sessionId) return;
    try {
      const next = await api.getMonitoring(sessionId);
      setState(next);
      const live = Object.values(next.running).some(Boolean);
      setSummary(live ? await api.getMonitoringSummary(sessionId).catch(() => null) : null);
      setUpdatedAt(Date.now());
    } catch (err) {
      setError(errorText(err));
    }
  }, [sessionId]);

  useEffect(() => {
    setState(null);
    setSummary(null);
    setUpdatedAt(null);
    setError(null);
    setTab("health");
    void load();
    if (!sessionId) return undefined;
    const timer = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(timer);
  }, [load, sessionId]);

  // Opened on a tab (e.g. by an AI agent showing the user around)
  useEffect(() => {
    if (request?.tab) setTab(request.tab);
  }, [request]);

  const showError = useCallback((text: string) => setError(text), []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const toggle = (on: boolean) =>
    run(async () => {
      setState(await api.setMonitoring(sessionId!, on, state?.placement));
    });
  const place = (placement: "tool" | "node") =>
    run(async () => setState(await api.setMonitoring(sessionId!, true, placement)));
  const options = (change: MonitoringOptionChange) =>
    run(async () => setState(await api.setMonitoring(sessionId!, true, state?.placement, change)));
  const act = (action: "up" | "down") =>
    run(async () => {
      const result = await api.monitoringAction(sessionId!, action);
      if (result.code) setError(result.stderr || result.stdout);
      await load();
    });
  const status = state ? stackStatus(state) : null;

  return { state, summary, busy, error, setError, tab, setTab, updatedAt, reload: load, showError, toggle, place, options, act, status, request };
}

export type MonitoringController = ReturnType<typeof useMonitoringController>;
