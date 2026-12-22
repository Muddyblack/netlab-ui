import {
  Alert, Box, Chip, CircularProgress, Dialog, DialogContent, DialogTitle, FormControlLabel, IconButton, Stack,
  Switch, Tab, Tabs, Tooltip, Typography
} from "@mui/material";
import { useIsPhone } from "../../hooks/useIsPhone";
import CloseIcon from "@mui/icons-material/Close";
import {
  type FaultTestPrefill, openMonitoringDialog, useMonitoringDialogRequest
} from "../../host/monitoringDialogStore";
import { FaultsTab } from "./monitoring/FaultsTab";
import { HealthTab } from "./monitoring/HealthTab";
import { SetupTab } from "./monitoring/SetupTab";
import { type MonitoringController, type TabId, useMonitoringController } from "./monitoring/useMonitoringController";

/** The open tab's content, shared by the dialog and the side panel. */
function MonitoringTabContent({ c, sessionId, prefill }: { c: MonitoringController; sessionId: string; prefill?: FaultTestPrefill }) {
  const { state, summary, busy, tab, updatedAt, reload, showError, place, options, act } = c;
  if (!state) return null;
  if (tab === "health") return <HealthTab state={state} summary={summary} updatedAt={updatedAt} />;
  if (tab === "faults") return <FaultsTab sessionId={sessionId} state={state} prefill={prefill} onError={showError} />;
  return (
    <SetupTab
      sessionId={sessionId}
      state={state}
      busy={busy}
      onPlace={(value) => void place(value)}
      onAction={(action) => void act(action)}
      onOptions={(change) => void options(change)}
      onScopeChanged={() => void reload()}
    />
  );
}

/** The dialog's title row: lab state, a spinner while busy, and the switch that turns monitoring on or off. */
function MonitoringTitleRow({ c }: { c: MonitoringController }) {
  const { state, busy, toggle, status } = c;
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
      <Typography variant="h6" component="span">
        Monitoring
      </Typography>
      {status && (
        <Chip
          size="small"
          color={status.color}
          variant={status.color === "default" ? "outlined" : "filled"}
          label={status.label}
        />
      )}
      {busy && <CircularProgress size={14} />}
      <Box sx={{ flex: 1 }} />
      {state && (
        <Tooltip
          title={state.enabled ? "Stop monitoring this lab" : "Monitor this lab (every deploy)"}
        >
          <Stack direction="row" sx={{ alignItems: "center" }}>
            <Typography variant="body2" color="text.secondary" sx={{ display: { xs: "none", sm: "block" } }}>
              Monitor this lab
            </Typography>
            <Switch
              checked={state.enabled}
              disabled={busy || !state.pluginAvailable}
              onChange={(_event, on) => void toggle(on)}
              slotProps={{ input: { "aria-label": "Monitor this lab" } }}
            />
          </Stack>
        </Tooltip>
      )}
    </Stack>
  );
}

/** Before monitoring is on: loading, the plugin missing, or what switching it on gives. */
function MonitoringIntro({ c }: { c: MonitoringController }) {
  const { state, error } = c;
  if (!state) {
    return error ? null : (
      <Stack sx={{ alignItems: "center", py: 4 }}>
        <CircularProgress size={24} />
      </Stack>
    );
  }
  if (!state.pluginAvailable) return <Alert severity="warning">This installation does not ship the monitoring plugin.</Alert>;
  return (
    <Stack spacing={1} sx={{ py: 2 }}>
      <Typography variant="body1">
        Metrics, routing-protocol state and dashboards for this lab — for every device type.
      </Typography>
      <Typography variant="body2" color="text.secondary">
        Switch it on and netlab starts a small collector, a metrics store and Grafana with the
        lab. You then see the lab&apos;s health against what the topology defines, run repeatable
        link-failure tests and measure convergence.
      </Typography>
    </Stack>
  );
}

/** Lab monitoring (the netlab `monitoring` plugin): health against the topology,
 * repeatable fault tests, Grafana dashboards and setup. */
export function MonitoringDialog() {
  const request = useMonitoringDialogRequest();
  const sessionId = request?.sessionId ?? null;
  const c = useMonitoringController(sessionId, request);
  const phone = useIsPhone();
  if (!request || !sessionId) return null;
  const { state, error, setError, tab, setTab } = c;
  const close = () => openMonitoringDialog(null);
  const enabled = Boolean(state?.enabled);

  return (
    <Dialog
      open
      onClose={close}
      maxWidth="md"
      fullWidth
      fullScreen={phone} // checking a lab from a phone is what this dialog is for there
      slotProps={{ paper: { sx: { minHeight: phone ? undefined : 480 } } }}
    >
      <DialogTitle sx={{ pr: 6, pb: 0 }}>
        <MonitoringTitleRow c={c} />
        <IconButton
          aria-label="Close"
          onClick={close}
          sx={{ position: "absolute", right: 8, top: 8 }}
        >
          <CloseIcon />
        </IconButton>
        {enabled && (
          <Tabs
            value={tab}
            onChange={(_event, value: TabId) => setTab(value)}
            sx={{ mt: 0.5, minHeight: 40, "& .MuiTab-root": { minHeight: 40 } }}
          >
            <Tab value="health" label="Health" />
            <Tab value="faults" label="Fault tests" />
            <Tab value="setup" label="Setup" />
          </Tabs>
        )}
      </DialogTitle>
      <DialogContent dividers={enabled} sx={{ pt: 2 }}>
        {error && (
          <Alert
            severity="error"
            onClose={() => setError(null)}
            sx={{ mb: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word" }}
          >
            {error}
          </Alert>
        )}
        {enabled ? <MonitoringTabContent c={c} sessionId={sessionId} prefill={request.faultTest} /> : <MonitoringIntro c={c} />}
      </DialogContent>
    </Dialog>
  );
}

/** The same controls as the dialog, docked as a tab of the right-hand panel. */
export function MonitoringPanel({ sessionId }: { sessionId: string }) {
  const c = useMonitoringController(sessionId, null);
  const { state, busy, error, setError, tab, setTab, toggle, status } = c;
  return (
    <Box sx={{ p: 1.5, overflow: "auto", height: "100%" }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
        <Typography variant="subtitle1">Monitoring</Typography>
        {status && <Chip size="small" color={status.color} variant={status.color === "default" ? "outlined" : "filled"} label={status.label} />}
        {busy && <CircularProgress size={14} />}
        <Box sx={{ flex: 1 }} />
        {state && (
          <Tooltip title={state.enabled ? "Stop monitoring this lab" : "Monitor this lab (every deploy)"}>
            <FormControlLabel
              labelPlacement="start"
              label={<Typography variant="body2" color="text.secondary">Monitor this lab</Typography>}
              sx={{ mr: 0 }}
              control={
                <Switch
                  size="small"
                  checked={state.enabled}
                  disabled={busy || !state.pluginAvailable}
                  onChange={(_event, on) => void toggle(on)}
                />
              }
            />
          </Tooltip>
        )}
      </Stack>
      {error && (
        <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 1, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
          {error}
        </Alert>
      )}
      {!state && !error && (
        <Stack sx={{ alignItems: "center", py: 3 }}>
          <CircularProgress size={22} />
        </Stack>
      )}
      {state?.enabled && (
        <>
          <Tabs value={tab} onChange={(_event, value: TabId) => setTab(value)} variant="fullWidth" sx={{ minHeight: 36, mb: 1.5, "& .MuiTab-root": { minHeight: 36 } }}>
            <Tab value="health" label="Health" />
            <Tab value="faults" label="Fault tests" />
            <Tab value="setup" label="Setup" />
          </Tabs>
          <MonitoringTabContent c={c} sessionId={sessionId} />
        </>
      )}
    </Box>
  );
}
