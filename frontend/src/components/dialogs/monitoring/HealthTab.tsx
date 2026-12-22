import { useEffect, useState } from "react";
import {
  Alert, Autocomplete, Box, Button, Divider, MenuItem, MenuList, Popover, Stack, TextField, Typography,
  createFilterOptions
} from "@mui/material";
import { openWebTab } from "../../../host/webTabStore";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutlined";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import { type MonitoringState, type MonitoringSummary } from "../../../api/client";
import { openMonitoringDialog } from "../../../host/monitoringDialogStore";

function grafanaUrl(port: number, uid: string, vars: Record<string, string> = {}): string {
  const url = new URL(`http://${window.location.hostname}:${port}/d/${uid}/`);
  for (const [key, value] of Object.entries(vars)) url.searchParams.set(`var-${key}`, value);
  return url.toString();
}

/** Grafana as a tab of this app; a plain browser tab when the user prefers that
 * (Settings → General) or the app cannot host one. */
function showGrafana(url: string, title: string): void {
  if (openWebTab({ url, title, subtitle: "Grafana" })) openMonitoringDialog(null);
  else window.open(url, "_blank", "noopener,noreferrer");
}

function HealthTile({ label, up, expected }: { label: string; up: number; expected: number }) {
  const short = expected > 0 && up < expected;
  return (
    <Box
      sx={{
        flex: "1 1 0",
        minWidth: 100,
        borderRadius: 1,
        px: 1.5,
        py: 0.75,
        bgcolor: "action.hover",
        outline: short ? "1px solid" : "none",
        outlineColor: "warning.main"
      }}
    >
      <Typography variant="caption" color="text.secondary" noWrap>
        {label}
      </Typography>
      <Typography
        variant="h6"
        sx={{ lineHeight: 1.25, color: short ? "warning.main" : "text.primary" }}
      >
        {up}
        {expected > 0 && (
          <Typography component="span" variant="body2" color="text.secondary">
            {" "}
            / {expected}
          </Typography>
        )}
      </Typography>
    </Box>
  );
}

/** Re-renders every `ms`, for "updated 5 s ago". */
function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(timer);
  }, [ms]);
  return now;
}

function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`;
}

/** Labs can have hundreds of nodes and links: pickers list the first matches and search the rest. */
export const firstMatches = createFilterOptions<string>({ limit: 50 });

/** One menu for all dashboards: lab overview, routing, and a search for a node's detail. */
function DashboardMenu({ port, dash, nodes, live }: {
  port: number;
  dash: Record<string, string>;
  nodes: string[];
  live: boolean;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = (url: string, title: string) => {
    setAnchor(null);
    showGrafana(url, title);
  };
  return (
    <>
      <Button
        size="small"
        variant="outlined"
        disabled={!live}
        startIcon={<ShowChartIcon fontSize="small" />}
        endIcon={<ArrowDropDownIcon />}
        onClick={(event) => setAnchor(event.currentTarget)}
        sx={{ textTransform: "none", alignSelf: "flex-start" }}
      >
        Open dashboard
      </Button>
      {/* A Popover, not a Menu: a Menu's type-to-select would steal the node search's keys. */}
      <Popover
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{ paper: { sx: { width: 280 } } }}
      >
        <MenuList dense>
          {dash.overview && <MenuItem onClick={() => open(grafanaUrl(port, dash.overview), "Lab overview")}>Lab overview</MenuItem>}
          {dash.routing && <MenuItem onClick={() => open(grafanaUrl(port, dash.routing), "Routing and convergence")}>Routing and convergence</MenuItem>}
        </MenuList>
        {dash.node && nodes.length > 0 && (
          <>
            <Divider />
            <Box sx={{ p: 1.5 }}>
              <Autocomplete
                size="small"
                options={nodes}
                filterOptions={firstMatches}
                onChange={(_event, name) => { if (name) open(grafanaUrl(port, dash.node, { node: name }), `Node detail: ${name}`); }}
                renderInput={(params) => <TextField {...params} label="Node detail" placeholder={`Find one of ${nodes.length} nodes`} />}
              />
            </Box>
          </>
        )}
      </Popover>
    </>
  );
}

/** Sessions and adjacencies the topology defines that are not up, or a line saying all are. */
function MissingList({ missing }: { missing: MonitoringSummary["missing"] }) {
  if (missing.length === 0) {
    return (
      <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
        <CheckCircleOutlineIcon fontSize="small" color="success" />
        <Typography variant="body2" color="text.secondary">
          Every session and adjacency the topology defines is up.
        </Typography>
      </Stack>
    );
  }
  return (
    <Alert severity="warning" variant="outlined">
      <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
        Defined in the topology but not up
      </Typography>
      {missing.slice(0, 10).map((item) => (
        <Typography
          key={`${item.protocol}-${item.node}-${item.peer}-${item.detail}`}
          variant="body2"
        >
          {item.protocol} · {item.node}{item.peer ? ` → ${item.peer}` : ""}
          {item.detail ? ` (${item.detail})` : ""}
        </Typography>
      ))}
      {missing.length > 10 && (
        <Typography variant="body2">… and {missing.length - 10} more</Typography>
      )}
    </Alert>
  );
}

/** Says when the numbers cover only part of the lab (a monitoring scope, or nodes with host metrics only). */
function CoverageNote({ state }: { state: MonitoringState }) {
  if (state.nodesMonitored >= state.nodesTotal && state.nodesHostOnly === 0) return null;
  return (
    <Typography variant="caption" color="text.secondary" component="div">
      Monitoring {state.nodesMonitored} of {state.nodesTotal} nodes
      {state.nodesHostOnly > 0 ? `, ${state.nodesHostOnly} of them host metrics only` : ""}: the numbers above
      are for those. Change it under Setup.
    </Typography>
  );
}

export function HealthTab({ state, summary, updatedAt }: {
  state: MonitoringState;
  summary: MonitoringSummary | null;
  /** When the numbers were last fetched (ms), or null before the first answer. */
  updatedAt: number | null;
}) {
  const now = useNow(5000);
  const port = state.grafanaPort ?? null;
  const dash = state.dashboards ?? {};
  const nodes = state.coverage.map((item) => item.node);
  // Grafana is part of the stack that starts with the lab: before a deploy there is nothing to open.
  const live = state.enabled && state.labDeployed && state.rendered && Object.values(state.running).some(Boolean);
  // A protocol the topology does not define has no tile: a 0 there reads as an outage.
  const protocols = summary
    ? [
        { label: "BGP sessions", up: summary.bgpUp, expected: summary.bgpExpected },
        { label: "OSPF adjacencies", up: summary.ospfUp, expected: summary.ospfExpected },
        { label: "IS-IS adjacencies", up: summary.isisUp, expected: summary.isisExpected },
        { label: "VXLAN VNIs", up: summary.vxlanUp, expected: summary.vxlanExpected }
      ].filter((item) => item.expected > 0)
    : [];
  return (
    <Stack spacing={2}>
      {summary ? (
        <>
          {/* What is down comes first: it's the reason to look. */}
          <MissingList missing={summary.missing} />
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
            <HealthTile label="Nodes up" up={summary.nodesUp} expected={summary.nodes} />
            {protocols.map((item) => (
              <HealthTile key={item.label} label={item.label} up={item.up} expected={item.expected} />
            ))}
          </Stack>
          <CoverageNote state={state} />
          {updatedAt !== null && (
            <Typography variant="caption" color="text.secondary">
              Updated {ago(updatedAt, now)} · refreshes every 10 s
            </Typography>
          )}
        </>
      ) : (
        <Typography variant="body2" color="text.secondary">
          Health appears here while monitoring runs.
        </Typography>
      )}
      {port && (dash.overview || dash.routing || dash.node) && (
        <Stack spacing={0.5}>
          <DashboardMenu port={port} dash={dash} nodes={nodes} live={live} />
          {!live && (
            <Typography variant="caption" color="text.secondary">
              Grafana runs with the lab: deploy it to open the dashboards.
            </Typography>
          )}
        </Stack>
      )}
    </Stack>
  );
}
