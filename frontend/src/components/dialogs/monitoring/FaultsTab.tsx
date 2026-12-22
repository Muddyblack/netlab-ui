import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert, Autocomplete, Box, Button, Checkbox, Chip, FormControlLabel, LinearProgress, MenuItem, Stack, TextField,
  Typography
} from "@mui/material";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import StopIcon from "@mui/icons-material/Stop";
import {
  api, type MonitoringState, type FaultTests, type ScenarioRun, type ValidationCheck
} from "../../../api/client";
import { type FaultTestPrefill } from "../../../host/monitoringDialogStore";
import { firstMatches } from "./HealthTab";
import { errorText } from "./stack";

function seconds(value: number | null | undefined, digits = 2): string {
  return value === null || value === undefined ? "—" : `${value.toFixed(digits)} s`;
}

/** Recovery times come from device timestamps in whole seconds (FRR): 0 means under a second. */
function recovery(value: number | null | undefined): string {
  return value !== null && value !== undefined && value < 0.01 ? "< 1 s" : seconds(value);
}

const VERDICT_TONES: Record<string, string> = {
  passed: "success.main",
  done: "success.main",
  failed: "error.main",
  running: "primary.main",
};

/** The run's outcome, coloured explicitly (the app theme flattens Chip colours). */
function VerdictChip({ value, title }: { value: string; title?: string }) {
  const tone = VERDICT_TONES[value] ?? "warning.main";
  return (
    <Chip
      size="small"
      variant="outlined"
      label={value}
      title={title}
      sx={{ color: tone, borderColor: tone, fontWeight: 600 }}
    />
  );
}

/** passed/failed for a finished run with a verdict, else its status (running, cancelled, …). */
function verdictOf(run: ScenarioRun): string {
  const result = run.summary.verdict?.result;
  return run.status === "done" && result ? result : run.status;
}

/** "2/2 passed" for a cycle's netlab validate results, with every test in the tooltip. */
function checksText(checks: ValidationCheck[]): { text: string; failed: boolean; detail: string } {
  const failed = checks.filter((check) => check.passed === false);
  const detail = checks
    .map((check) => {
      let status = "—";
      if (check.passed === false) status = "FAIL";
      else if (check.passed) status = "pass";
      const time =
        check.passed && check.seconds !== null && check.seconds !== undefined
          ? ` in ${check.seconds} s`
          : "";
      return `${status} ${check.test}${time}${check.message ? `: ${check.message}` : ""}`;
    })
    .join("\n");
  const text = failed.length
    ? `${failed.length} of ${checks.length} failed`
    : `${checks.length}/${checks.length} passed`;
  return { text, failed: failed.length > 0, detail };
}

function ValidateCell({
  during,
  after,
  cell
}: {
  during: ValidationCheck[];
  after: ValidationCheck[];
  cell: Record<string, unknown>;
}) {
  const down = during.length ? checksText(during) : null;
  const up = after.length ? checksText(after) : null;
  return (
    <Typography
      sx={{ ...cell, color: up?.failed ? "error.main" : "text.secondary" }}
      noWrap
      title={[down && `While down:\n${down.detail}`, up && `After recovery:\n${up.detail}`]
        .filter(Boolean)
        .join("\n\n")}
    >
      {up ? `after: ${up.text}` : ""}
      {up && down ? " · " : ""}
      {down ? `while down: ${down.text}` : ""}
    </Typography>
  );
}

function ScenarioResults({ run }: { run: ScenarioRun }) {
  const cell = { py: 0.25, px: 1, fontSize: 13 } as const;
  const validated = run.results.some(
    (cycle) => (cycle.after ?? []).length || (cycle.during ?? []).length
  );
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "auto auto auto auto 1fr",
        columnGap: 0,
        borderRadius: 1,
        overflow: "hidden",
        border: 1,
        borderColor: "divider"
      }}
    >
      {[
        "Cycle",
        "Noticed after",
        "Down at worst",
        "Recovered after",
        validated ? "netlab validate" : ""
      ].map((head) => (
        <Typography
          key={head || "x"}
          variant="caption"
          color="text.secondary"
          sx={{ ...cell, bgcolor: "action.hover" }}
        >
          {head}
        </Typography>
      ))}
      {run.results.map((cycle) => (
        <Box key={cycle.cycle} sx={{ display: "contents" }}>
          <Typography sx={cell}>{cycle.cycle}</Typography>
          <Typography sx={cell}>{seconds(cycle.reactionSeconds)}</Typography>
          <Typography sx={cell}>{cycle.impact}</Typography>
          <Typography
            sx={{
              ...cell,
              color: cycle.recoverySeconds === null && cycle.upAt ? "warning.main" : undefined
            }}
          >
            {recoveryLabel(cycle.upAt, cycle.recoverySeconds)}
          </Typography>
          {validated ? (
            <ValidateCell during={cycle.during ?? []} after={cycle.after ?? []} cell={cell} />
          ) : (
            <Typography
              sx={{ ...cell, color: "text.secondary" }}
              noWrap
              title={cycle.affected.join("\n")}
            >
              {precisionLabel(cycle.recoveryExact, cycle.upAt)}
            </Typography>
          )}
        </Box>
      ))}
    </Box>
  );
}

function recoveryLabel(upAt: unknown, recoverySeconds: number | null | undefined): string {
  if (!upAt) return "—";
  return recoverySeconds === null ? "not recovered" : recovery(recoverySeconds);
}

function precisionLabel(exact: unknown, upAt: unknown): string {
  if (exact) return "device timestamps (1 s)";
  return upAt ? "sampled (0.5 s)" : "";
}

type FaultEnd = "a" | "b" | "both";
type FaultLink = MonitoringState["links"][number];
type ScenarioStart = Parameters<typeof api.startScenario>[0];

/** The interfaces a quick test takes down: one end of the link, the other, or both. */
function faultEnds(chosen: FaultLink | undefined, end: FaultEnd) {
  if (!chosen) return [];
  return [
    ...(end !== "b" ? [{ node: chosen.a_node, ifname: chosen.a_ifname }] : []),
    ...(end !== "a" && chosen.b_node ? [{ node: chosen.b_node, ifname: chosen.b_ifname }] : [])
  ];
}

/** The lab's fault test runs, polled (fast while one runs), and starting one. */
function useFaultRuns(sessionId: string, onError: (text: string) => void) {
  const [runs, setRuns] = useState<ScenarioRun[]>([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setRuns(await api.listScenarios(sessionId));
    } catch (err) {
      onError(errorText(err));
    }
  }, [sessionId, onError]);
  const running = runs.find((run) => run.status === "running");
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), running ? 1500 : 10000);
    return () => window.clearInterval(timer);
  }, [load, running]);
  const start = async (request: Omit<ScenarioStart, "sessionId">) => {
    setBusy(true);
    try {
      await api.startScenario({ sessionId, ...request });
      await load();
    } catch (err) {
      onError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return { runs, running, busy, load, start };
}

/** One of the lab's own fault tests (monitoring.faults): what it does, its last verdict, and Run. */
function DefinedFaultRow({ fault, last, disabled, onRun }: {
  fault: FaultTests["faults"][number];
  last: ScenarioRun | undefined;
  disabled: boolean;
  onRun: () => void;
}) {
  const verdict = last?.summary.verdict?.result;
  return (
    <Stack
      direction="row"
      spacing={1.5}
      sx={{ alignItems: "center", px: 1.25, py: 0.75, border: 1, borderColor: "divider", borderRadius: 1 }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {fault.name}
          {fault.description && (
            <Typography component="span" variant="body2" color="text.secondary">
              {" "}
              — {fault.description}
            </Typography>
          )}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {fault.links.join(", ")} · {fault.cycles}× down {fault.down}s / up {fault.up}s
          {fault.validateAfter
            ? ` · validate ${fault.validateAfter.length ? fault.validateAfter.join(", ") : "all"}`
            : ""}
          {fault.expectRecovery !== null && fault.expectRecovery !== undefined
            ? ` · recovery ≤ ${fault.expectRecovery} s`
            : ""}
        </Typography>
      </Box>
      {verdict && (verdict === "passed" || verdict === "failed") && (
        <VerdictChip
          value={verdict}
          title={`Last run ${new Date(last.startedAt * 1000).toLocaleString()}`}
        />
      )}
      <Button
        size="small"
        variant="outlined"
        startIcon={<PlayArrowIcon />}
        disabled={disabled}
        onClick={onRun}
      >
        Run
      </Button>
    </Stack>
  );
}

/** The quick test: pick a link (and which end), the schedule, and run it once. An AI agent can fill it in. */
function QuickTest({ links, prefill, hasDefined, validationTests, running, busy, onStart, onStop }: {
  links: FaultLink[];
  prefill?: FaultTestPrefill;
  hasDefined: boolean;
  validationTests: number;
  running: ScenarioRun | undefined;
  busy: boolean;
  onStart: (request: Omit<ScenarioStart, "sessionId">) => Promise<void>;
  onStop: () => void;
}) {
  const [link, setLink] = useState(links[0]?.link ?? "");
  const [end, setEnd] = useState<FaultEnd>("a");
  const [cycles, setCycles] = useState(3);
  const [down, setDown] = useState(10);
  const [up, setUp] = useState(30);
  const [validate, setValidate] = useState(false);
  // Filled in by an AI agent: highlight Run until the user starts it
  const [suggested, setSuggested] = useState(false);
  useEffect(() => {
    if (!prefill) return;
    setLink(prefill.link);
    setEnd(prefill.end);
    setCycles(prefill.cycles);
    setDown(prefill.down);
    setUp(prefill.up);
    setSuggested(true);
  }, [prefill]);
  useEffect(() => {
    if (!links.some((item) => item.link === link) && links[0]) setLink(links[0].link);
  }, [links, link]);

  const chosen = links.find((item) => item.link === link);
  const ends = faultEnds(chosen, end);
  const start = async () => {
    setSuggested(false);
    await onStart({
      links: ends,
      cycles,
      downSeconds: down,
      upSeconds: up,
      settleSeconds: Math.max(60, up * 2),
      validateAfter: validate ? [] : null
    });
  };
  return (
    <>
    <Typography variant="overline" color="text.secondary" sx={{ mb: -1.5 }}>
      {hasDefined ? "Quick test" : "Test a link"}
    </Typography>
    <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
      <Autocomplete
        size="small"
        options={links.map((item) => item.link)}
        value={link || null}
        onChange={(_event, value) => setLink(value ?? "")}
        filterOptions={firstMatches}
        disableClearable={Boolean(link)}
        sx={{ minWidth: 220, flex: "1 1 220px" }}
        renderInput={(params) => <TextField {...params} label="Link" placeholder="Type to find a link" />}
      />
      {chosen?.b_node && (
        <TextField
          select
          size="small"
          label="Take down"
          value={end}
          onChange={(event) => setEnd(event.target.value as FaultEnd)}
          sx={{ minWidth: 140 }}
        >
          <MenuItem value="a">
            {chosen.a_node} {chosen.a_ifname}
          </MenuItem>
          <MenuItem value="b">
            {chosen.b_node} {chosen.b_ifname}
          </MenuItem>
          <MenuItem value="both">both ends</MenuItem>
        </TextField>
      )}
      <TextField
        size="small"
        type="number"
        label="Cycles"
        value={cycles}
        onChange={(event) => setCycles(Number(event.target.value))}
        sx={{ width: 84 }}
        slotProps={{ htmlInput: { min: 1, max: 100 } }}
      />
      <TextField
        size="small"
        type="number"
        label="Down (s)"
        value={down}
        onChange={(event) => setDown(Number(event.target.value))}
        sx={{ width: 96 }}
        slotProps={{ htmlInput: { min: 1 } }}
      />
      <TextField
        size="small"
        type="number"
        label="Up (s)"
        value={up}
        onChange={(event) => setUp(Number(event.target.value))}
        sx={{ width: 90 }}
        slotProps={{ htmlInput: { min: 1 } }}
      />
      {running ? (
        <Button
          variant="outlined"
          color="error"
          startIcon={<StopIcon />}
          onClick={onStop}
        >
          Stop
        </Button>
      ) : (
        <Button
          variant="contained"
          startIcon={<PlayArrowIcon />}
          disabled={busy || ends.length === 0}
          onClick={() => void start()}
          sx={
            suggested
              ? { outline: 3, outlineColor: "primary.light", outlineOffset: 2 }
              : undefined
          }
        >
          Run
        </Button>
      )}
    </Stack>
    {validationTests > 0 && (
      <FormControlLabel
        sx={{ mt: -1 }}
        control={
          <Checkbox
            size="small"
            checked={validate}
            onChange={(event) => setValidate(event.target.checked)}
          />
        }
        label={
          <Typography variant="body2" color="text.secondary">
            Run the lab&apos;s netlab validate tests after each recovery (
            {validationTests})
          </Typography>
        }
      />
    )}
    {!hasDefined && (
      <Typography variant="caption" color="text.secondary" sx={{ mt: -1 }}>
        Tip: write repeatable fault tests into the topology (<code>monitoring.faults</code>), with
        netlab validate checks and a pass/fail limit — they show up here with a Run button.
      </Typography>
    )}
    {suggested && !running && (
      <Typography variant="caption" color="primary">
        Set up by your AI agent — check the link and timing, then press Run.
      </Typography>
    )}
    </>
  );
}

/** The newest run: what it tested, its verdict and reasons, progress while it runs, and the recovery times. */
function LatestRun({ run: latest }: { run: ScenarioRun }) {
  return (
    <Box>
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: "baseline", flexWrap: "wrap", mb: 0.75 }}
        useFlexGap
      >
        <Typography variant="subtitle2">
          {latest.name ? `${latest.name} · ` : ""}
          {latest.links.map((item) => `${item.node} ${item.ifname}`).join(" + ")}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {latest.cycles}× down {latest.downSeconds}s / up {latest.upSeconds}s ·{" "}
          {new Date(latest.startedAt * 1000).toLocaleString()}
        </Typography>
        <VerdictChip value={verdictOf(latest)} />
      </Stack>
      {(latest.summary.verdict?.reasons ?? []).length > 0 && (
        <Alert severity="error" variant="outlined" sx={{ mb: 1, py: 0 }}>
          {(latest.summary.verdict?.reasons ?? []).map((reason) => (
            <Typography key={reason} variant="body2">
              {reason}
            </Typography>
          ))}
        </Alert>
      )}
      {latest.status === "running" && (
        <Box sx={{ mb: 1 }}>
          <LinearProgress
            variant="determinate"
            value={(100 * Math.max(0, latest.results.length - 1)) / latest.cycles}
          />
          <Typography variant="caption" color="text.secondary">
            {latest.message}
          </Typography>
        </Box>
      )}
      {latest.status !== "running" && latest.message && latest.status !== "done" && (
        <Alert severity="warning" sx={{ mb: 1 }}>
          {latest.message}
        </Alert>
      )}
      {latest.results.length > 0 && <ScenarioResults run={latest} />}
      {latest.summary.recovery && (
        <Typography variant="body2" sx={{ mt: 1 }}>
          {latest.summary.recovery.min === latest.summary.recovery.max
            ? `Recovery ${recovery(latest.summary.recovery.min)}`
            : `Recovery ${recovery(latest.summary.recovery.min)} – ${recovery(latest.summary.recovery.max)} ` +
              `(avg ${recovery(latest.summary.recovery.avg)})`}
          {latest.summary.notRecovered > 0
            ? ` · ${latest.summary.notRecovered} not recovered`
            : ""}
        </Typography>
      )}
    </Box>
  );
}

/** Up to five runs before the newest one, one line each. */
function EarlierRuns({ runs, latest }: { runs: ScenarioRun[]; latest: ScenarioRun | undefined }) {
  return (
    <Box>
      <Typography variant="overline" color="text.secondary">
        Earlier runs
      </Typography>
      {runs.slice(latest === runs[0] ? 1 : 0, 6).map((run) => (
        <Typography key={run.id} variant="body2" color="text.secondary">
          {new Date(run.startedAt * 1000).toLocaleString()} · {run.name ? `${run.name} · ` : ""}
          {run.links.map((item) => `${item.node} ${item.ifname}`).join(" + ")} · {run.cycles}× ·{" "}
          recovery avg {recovery(run.summary.recovery?.avg)} · {verdictOf(run)}
        </Typography>
      ))}
    </Box>
  );
}

export function FaultsTab({
  sessionId,
  state,
  prefill,
  onError
}: {
  sessionId: string;
  state: MonitoringState;
  prefill?: FaultTestPrefill;
  onError: (text: string) => void;
}) {
  const links = useMemo(() => state.links ?? [], [state.links]); // a fresh [] each render re-ran QuickTest's link check
  const [defined, setDefined] = useState<FaultTests>({ faults: [], validationTests: [] });
  useEffect(() => {
    void api.listFaultTests(sessionId).then(setDefined, () => undefined);
  }, [sessionId]);
  const { runs, running, busy, load, start } = useFaultRuns(sessionId, onError);
  const latest = running ?? runs[0];
  const live = Object.values(state.running).some(Boolean);
  const lastVerdict = (name: string) => runs.find((run) => run.name === name && run.status !== "running");

  if (!live)
    return (
      <Typography variant="body2" color="text.secondary">
        Fault tests need monitoring running in a deployed lab.
      </Typography>
    );
  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        Take a link down and up on a schedule and measure how fast the lab notices and recovers —
        every cycle is marked on the Grafana dashboards and kept with the lab for comparison.
      </Typography>
      {defined.faults.length > 0 && (
        <Box>
          <Typography variant="overline" color="text.secondary">
            This lab&apos;s fault tests
          </Typography>
          <Stack spacing={0.75}>
            {defined.faults.map((fault) => (
              <DefinedFaultRow
                key={fault.name}
                fault={fault}
                last={lastVerdict(fault.name)}
                disabled={busy || Boolean(running)}
                onRun={() => void start({ name: fault.name })}
              />
            ))}
          </Stack>
        </Box>
      )}
      <QuickTest
        links={links}
        prefill={prefill}
        hasDefined={defined.faults.length > 0}
        validationTests={defined.validationTests.length}
        running={running}
        busy={busy}
        onStart={start}
        onStop={() => { if (running) void api.cancelScenario(running.id).then(load); }}
      />
      {latest && <LatestRun run={latest} />}
      {runs.length > 1 && <EarlierRuns runs={runs} latest={latest} />}
    </Stack>
  );
}
