import { useCallback, useEffect, useMemo, useState } from "react";
import { useNodes } from "@containerlab/clab-ui";
import { api, HttpError, type AssistantCapabilities } from "../api/client";
import { rememberAgents } from "../components/agents/agentNames";

/** The optional AI agent service: whether this backend has it, and what is selected on the canvas for it. */
export function useAssistantService(sessionId: string | null) {
  const canvasNodes = useNodes();
  // Null until probed, and stays null when the optional MCP backend isn't
  // installed — which is what keeps the AI agents button out of the toolbar.
  const [assistantCapabilities, setAssistantCapabilities] = useState<AssistantCapabilities | null>(null);
  // What the AI agents button can say about the service: "ready" once the probe was answered, "absent" when
  // this backend runs without the assistant extra (the endpoint 404s, which is final), "connecting" while the
  // probe keeps failing for any other reason (the backend still starting or reloading).
  const [assistantStatus, setAssistantStatus] = useState<"connecting" | "ready" | "absent">("connecting");

  /** Ask the backend what the AI agents panel needs. True once it has an answer, false when it should ask again. */
  const refreshAssistantCapabilities = useCallback(async (): Promise<boolean> => {
    try {
      const capabilities = await api.assistantCapabilities();
      rememberAgents(capabilities.harnesses ?? []);
      setAssistantCapabilities(capabilities.enabled ? capabilities : null);
      setAssistantStatus(capabilities.enabled ? "ready" : "absent");
      return true;
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) {
        setAssistantCapabilities(null);
        setAssistantStatus("absent");
        return true;
      }
      // Not an answer: a dropped request or a backend that is not up yet. Keep what is known and ask again.
      return false;
    }
  }, []);

  // A probe that gave up at the first failure left the panel unavailable until the page was reloaded, so the
  // toolbar button vanished (or did nothing) whenever the backend was not ready at that moment.
  useEffect(() => {
    let timer: number | undefined;
    let cancelled = false;
    let delay = 2000;
    const probe = async () => {
      if ((await refreshAssistantCapabilities()) || cancelled) return;
      timer = window.setTimeout(() => void probe(), delay);
      delay = Math.min(delay * 2, 30000);
    };
    void probe();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [refreshAssistantCapabilities]);
  const retryAssistant = useCallback(() => void refreshAssistantCapabilities(), [refreshAssistantCapabilities]);

  // Agents' get_selection_context tool reads what is selected on the canvas.
  const selectedNodeIds = useMemo(
    () => canvasNodes.filter((node) => node.selected).map((node) => node.id).sort().join(","),
    [canvasNodes]
  );
  useEffect(() => {
    if (!assistantCapabilities || !sessionId) return;
    const timer = window.setTimeout(() => {
      void api.setAssistantSelection(sessionId, selectedNodeIds ? selectedNodeIds.split(",") : []).catch(() => undefined);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [assistantCapabilities, sessionId, selectedNodeIds]);

  return { assistantCapabilities, assistantStatus, retryAssistant };
}
