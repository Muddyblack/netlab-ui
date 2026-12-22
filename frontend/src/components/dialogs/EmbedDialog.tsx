import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Link, MenuItem, Stack, Switch, TextField, Typography
} from "@mui/material";
import { useEdges, useNodes, useTopoViewerStore } from "@containerlab/clab-ui";

import { buildEmbedLab, embedAttributes, embedPage, embedSnippet, type EmbedLab, type EmbedOptions } from "../../embed/buildEmbed";
import { loadViewerComponent, zipWithViewer } from "../../embed/viewerFiles";
import { showEmbedDialog, useEmbedDialogShown } from "../../host/embedStore";

const DOCS_URL = "https://github.com/Muddyblack/netlab-ui/blob/main/docs/embed.md";
const PREVIEW_HEIGHT = 340;

/** The diagram as the page will show it. The element reads its attributes once, so a change makes a new one. */
function Preview({ lab, options }: { lab: EmbedLab; options: EmbedOptions }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    loadViewerComponent().then(() => {
      if (!current) return;
      const element = document.createElement("clab-topology");
      for (const [name, value] of Object.entries(embedAttributes(lab, { ...options, height: PREVIEW_HEIGHT }))) element.setAttribute(name, value);
      element.setAttribute("loading", "eager");
      const source = document.createElement("pre");
      source.textContent = lab.yaml;
      element.append(source);
      ref.current?.replaceChildren(element);
    }).catch((err: unknown) => { if (current) setError(err instanceof Error ? err.message : String(err)); });
    return () => { current = false; };
  }, [lab, options]);
  return error ? <Alert severity="error">{error}</Alert> : <Box ref={ref} data-testid="embed-preview" sx={{ minHeight: PREVIEW_HEIGHT }} />;
}

function EmbedForm() {
  const labName = useTopoViewerStore((state) => state.labName);
  const annotationsContent = useTopoViewerStore((state) => state.annotationsContent);
  const nodes = useNodes();
  const edges = useEdges();
  // The canvas as it was when the dialog opened: it cannot be edited behind it.
  const [lab] = useState(() => buildEmbedLab(labName, nodes, edges, annotationsContent));
  const [title, setTitle] = useState(labName);
  const [theme, setTheme] = useState<EmbedOptions["theme"]>("auto");
  const [height, setHeight] = useState("460");
  const [linkLabels, setLinkLabels] = useState(true);
  const [nodeDrag, setNodeDrag] = useState(false);
  const [viewerPath, setViewerPath] = useState("viewer");
  const [status, setStatus] = useState<{ severity: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const heightPx = Number(height);
  const heightValid = Number.isInteger(heightPx) && heightPx >= 240 && heightPx <= 1000;
  const options = useMemo<EmbedOptions>(
    () => ({ title: title.trim() || labName, theme, height: heightValid ? heightPx : 460, linkLabels, nodeDrag }),
    [title, labName, theme, heightValid, heightPx, linkLabels, nodeDrag],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(embedSnippet(lab, options, viewerPath));
      setStatus({ severity: "success", text: "HTML copied. The page also needs the viewer folder from the zip." });
    } catch {
      setStatus({ severity: "error", text: "The browser did not allow copying. Download the zip: snippet.html has the same HTML." });
    }
  };
  const download = async () => {
    setBusy(true);
    try {
      const blob = await zipWithViewer({ "index.html": embedPage(lab, options), "snippet.html": embedSnippet(lab, options, viewerPath) });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${labName.replace(/[^\w.-]+/g, "_") || "lab"}-diagram.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setStatus({ severity: "success", text: "Downloaded: index.html, snippet.html and the viewer folder." });
    } catch (err) {
      setStatus({ severity: "error", text: `Download failed: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            A diagram of this lab that readers can pan, zoom and hover, for your docs or blog. It has the names, devices, links and
            layout, and nothing else from the topology. <Link href={DOCS_URL} target="_blank" rel="noreferrer">How to add it to a page</Link>
          </Typography>
          <Preview lab={lab} options={options} />
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <TextField size="small" label="Title" value={title} onChange={(event) => setTitle(event.target.value)} sx={{ flex: 1 }} />
            <TextField select size="small" label="Theme" value={theme} onChange={(event) => setTheme(event.target.value as EmbedOptions["theme"])} sx={{ minWidth: 150 }}>
              <MenuItem value="auto">Like the page</MenuItem>
              <MenuItem value="light">Light</MenuItem>
              <MenuItem value="dark">Dark</MenuItem>
            </TextField>
            <TextField size="small" label="Height (px)" value={height} onChange={(event) => setHeight(event.target.value)} error={!heightValid}
              helperText={heightValid ? undefined : "240 to 1000"} sx={{ width: 120 }} />
          </Stack>
          <Stack direction="row" spacing={2} useFlexGap sx={{ flexWrap: "wrap" }}>
            <FormControlLabel control={<Switch size="small" checked={linkLabels && lab.hasInterfaces} disabled={!lab.hasInterfaces} onChange={(event) => setLinkLabels(event.target.checked)} />}
              label={lab.hasInterfaces ? "Interface names" : "Interface names (netlab has not assigned them yet)"} />
            <FormControlLabel control={<Switch size="small" checked={nodeDrag} onChange={(event) => setNodeDrag(event.target.checked)} />} label="Readers can move nodes" />
          </Stack>
          <TextField size="small" label="Address of the viewer folder on your site" value={viewerPath} onChange={(event) => setViewerPath(event.target.value)}
            helperText="Used in the copied HTML, e.g. /assets/viewer. All diagrams of a site share one folder." />
          {status && <Alert severity={status.severity}>{status.text}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="text" onClick={() => showEmbedDialog(false)}>Close</Button>
        <Button variant="outlined" onClick={() => void copy()}>Copy HTML</Button>
        <Button variant="contained" disabled={busy} onClick={() => void download()}>{busy ? "Packing…" : "Download zip"}</Button>
      </DialogActions>
    </>
  );
}

/** The open lab as an interactive diagram for any web page (containerlab's clab-viewer). */
export function EmbedDialog() {
  if (!useEmbedDialogShown()) return null;
  return (
    <Dialog open onClose={() => showEmbedDialog(false)} maxWidth="md" fullWidth>
      <DialogTitle>Embed in a web page</DialogTitle>
      <EmbedForm />
    </Dialog>
  );
}
