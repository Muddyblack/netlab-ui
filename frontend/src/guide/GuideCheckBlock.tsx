import { Alert, Box, Chip, Paper, Stack, Typography } from "@mui/material";
import { useTopoViewerStore } from "@containerlab/clab-ui";

import type { TeachingStep } from "../api/client";
import { ExerciseCheck } from "../components/lenses/teaching/ExerciseCheck";
import { parseCheckBlock } from "./checkBlock";

const VIEW: TeachingStep["view"] = {
  lens: "physical", family: "ipv4", routingLayers: [], revealRefs: [], dimOthers: false, focusRef: null,
};

/** A guide's ```check block: "Check my work" with the lab's `netlab validate`
 * tests. Unlike the other blocks it is only ticked off by passing. */
export function GuideCheckBlock({ code, sessionId, passed, setPassed }: {
  code: string;
  sessionId: string | null;
  passed: boolean;
  setPassed: (passed: boolean) => void;
}) {
  const deployed = useTopoViewerStore((state) => state.deploymentState === "deployed");
  const { tests, hint } = parseCheckBlock(code);
  if (tests.length === 0) {
    return <Alert severity="warning" variant="outlined">This check names no tests. Write the lab&apos;s <code>validate:</code> tests in it, one per line.</Alert>;
  }
  const step: TeachingStep = { id: "guide-check", caption: "", note: "", task: "", view: VIEW, checks: tests, hint };
  return (
    <Paper variant="outlined" data-testid="guide-check" sx={{ px: 1.5, py: 1, borderColor: passed ? "success.main" : "divider" }}>
      <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
        <Typography variant="caption" color="text.secondary">Checks</Typography>
        {tests.map((name) => <Chip key={name} size="small" variant="outlined" label={name} />)}
      </Stack>
      {sessionId && (
        <ExerciseCheck sessionId={sessionId} step={step} alreadyPassed={passed} disabled={!deployed}
          onPassed={() => setPassed(true)} onFailed={() => setPassed(false)} />
      )}
      {!deployed && <Box sx={{ mt: 0.5 }}><Typography variant="caption" color="text.secondary">Deploy the lab to check your work.</Typography></Box>}
    </Paper>
  );
}
