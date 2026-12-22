import { Box, Button, Chip, Stack, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from "@mui/material";
import { MonitoringOptions, type MonitoringOptionChange } from "../MonitoringOptions";
import { MonitoringScopeEditor } from "../MonitoringScopeEditor";
import { SetupSection } from "../SetupSection";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import StopIcon from "@mui/icons-material/Stop";
import { type MonitoringState } from "../../../api/client";

const METHOD_HELP: Record<string, string> = {
  host: "CPU, memory and interface counters read on the lab host (any container or libvirt VM)",
  frr: "OSPF, IS-IS, BGP, BFD and routes from the FRR daemons' sockets (no network needed)",
  gnmi: "gNMI streaming telemetry (OpenConfig / SR Linux) over the management network",
  snmp: "SNMP interface counters over the management network"
};

export function SetupTab({
  sessionId,
  state,
  busy,
  onPlace,
  onAction,
  onOptions,
  onScopeChanged
}: {
  sessionId: string;
  state: MonitoringState;
  busy: boolean;
  onPlace: (placement: "tool" | "node") => void;
  onAction: (action: "up" | "down") => void;
  onOptions: (change: MonitoringOptionChange) => void;
  onScopeChanged: () => void;
}) {
  const live = Object.values(state.running).some(Boolean);
  const groups = new Map<string, string[]>();
  for (const item of state.coverage) {
    const key = item.methods.join(" + ") || "nothing";
    groups.set(key, [...(groups.get(key) ?? []), item.node]);
  }
  const methodSummary = [...new Set(state.coverage.flatMap((item) => item.methods))].join(" · ");
  return (
    <Box sx={{ mx: -1.5, borderTop: 1, borderColor: "divider" }}>
      <MonitoringScopeEditor sessionId={sessionId} enabled={state.enabled} onChanged={onScopeChanged} />
      <SetupSection title="Runs" value={state.placement === "node" ? "As lab nodes" : "Next to the lab"}>
        <Stack spacing={1.25}>
          <ToggleButtonGroup
            size="small"
            exclusive
            fullWidth
            value={state.placement}
            disabled={busy || !state.enabled}
            onChange={(_event, value: "tool" | "node" | null) => {
              if (value) onPlace(value);
            }}
          >
            <ToggleButton value="tool">Next to lab</ToggleButton>
            <ToggleButton value="node">As lab nodes</ToggleButton>
          </ToggleButtonGroup>
          {state.enabled && state.labDeployed && state.rendered && state.placement === "tool" && (
            <Box>
              {live ? (
                <Button size="small" color="error" startIcon={<StopIcon />} disabled={busy} onClick={() => onAction("down")}>
                  Stop now
                </Button>
              ) : (
                <Button size="small" variant="contained" startIcon={<PlayArrowIcon />} disabled={busy} onClick={() => onAction("up")}>
                  Start now
                </Button>
              )}
            </Box>
          )}
        </Stack>
      </SetupSection>
      <MonitoringOptions state={state} busy={busy} onChange={onOptions} />
      <SetupSection title="Collected" value={methodSummary || "—"}>
        {state.coverage.length === 0 ? (
          <Typography variant="caption" color="text.secondary">Appears once the lab is created.</Typography>
        ) : (
          <Stack spacing={0.75}>
            {[...groups.entries()].map(([methods, nodes]) => (
              <Stack key={methods} direction="row" spacing={1} sx={{ alignItems: "center" }}>
                <Stack direction="row" spacing={0.5} sx={{ minWidth: 90 }}>
                  {methods.split(" + ").map((method) => (
                    <Tooltip key={method} title={METHOD_HELP[method] ?? method}>
                      <Chip size="small" variant={method === "host" ? "outlined" : "filled"} label={method} />
                    </Tooltip>
                  ))}
                </Stack>
                <Typography variant="caption" color="text.secondary" sx={{ fontFamily: "monospace" }}>
                  {nodes.join(", ")}
                </Typography>
              </Stack>
            ))}
          </Stack>
        )}
      </SetupSection>
    </Box>
  );
}
