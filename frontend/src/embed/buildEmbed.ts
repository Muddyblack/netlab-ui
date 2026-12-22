import { stringify } from "yaml";

/** What the canvas graph holds of a node or link, as far as a diagram needs it. */
export interface EmbedNode {
  id: string;
  type?: string;
  position: { x: number; y: number };
  data: Record<string, unknown>;
}
export interface EmbedEdge {
  source: string;
  target: string;
  data?: Record<string, unknown>;
}

export interface EmbedOptions {
  title: string;
  theme: "auto" | "light" | "dark";
  height: number;
  linkLabels: boolean;
  nodeDrag: boolean;
}

export interface EmbedLab {
  yaml: string;
  /** Annotations JSON in containerlab's format. */
  annotations: string;
  /** False while netlab has not named the interfaces yet. */
  hasInterfaces: boolean;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(record) : []);

/** The netlab device of a node on the canvas (frr), rather than the containerlab kind it runs as (linux). */
export function nodeDevice(data: Record<string, unknown>): string {
  const extra = record(data.extraData);
  return text(data.device) || text(extra.device) || text(extra.kind) || text(data.kind) || "linux";
}

/** How a node looks. Everything else saved for it (locations, custom data) stays out of a page others read. */
const NODE_LOOK = ["icon", "iconColor", "iconCornerRadius", "labelPosition", "direction", "labelBackgroundColor", "box", "groupId", "group"];
/** How the lab looks. Script buttons name commands on the lab host, so they are never exported. */
const VIEWER_LOOK = ["nodeStyle", "nodeBoxSpacing", "linkStyle", "linkCurvature", "endpointLabelOffset"];

const pick = (source: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));

/**
 * The lab on the canvas as clab-viewer reads it: a containerlab topology of
 * names, devices and links, plus the layout. Built from an allowlist, so
 * credentials, bind mounts and the like in a topology cannot end up in a page.
 */
export function buildEmbedLab(labName: string, nodes: readonly EmbedNode[], edges: readonly EmbedEdge[], annotationsContent: string): EmbedLab {
  let saved: Record<string, unknown> = {};
  try {
    saved = record(JSON.parse(annotationsContent || "{}"));
  } catch {
    // Unreadable annotations: the nodes' positions on the canvas are enough.
  }
  const devices = nodes.filter((node) => node.type === "topology-node");
  const names = new Set(devices.map((node) => node.id));
  const looks = new Map(list(saved.nodeAnnotations).map((node) => [text(node.id), node]));

  const links = edges.filter((edge) => names.has(edge.source) && names.has(edge.target));
  let hasInterfaces = true;
  const nextPort = new Map<string, number>();
  const endpoint = (node: string, name: unknown) => {
    if (text(name)) return `${node}:${text(name)}`;
    // A placeholder: the format needs a name. The labels are hidden then.
    hasInterfaces = false;
    const port = (nextPort.get(node) ?? 0) + 1;
    nextPort.set(node, port);
    return `${node}:port${port}`;
  };

  const yaml = stringify({
    name: labName || "lab",
    topology: {
      nodes: Object.fromEntries(devices.map((node) => [node.id, { kind: nodeDevice(node.data) }])),
      links: links.map((edge) => ({
        endpoints: [endpoint(edge.source, edge.data?.sourceEndpoint), endpoint(edge.target, edge.data?.targetEndpoint)],
      })),
    },
  }, { lineWidth: 0 });

  const annotations = {
    nodeAnnotations: devices.map((node) => ({
      ...(text(node.data.role) ? { icon: text(node.data.role) } : {}),
      ...pick(looks.get(node.id) ?? {}, NODE_LOOK),
      id: node.id,
      position: { x: Math.round(node.position.x), y: Math.round(node.position.y) },
    })),
    freeTextAnnotations: list(saved.freeTextAnnotations),
    // Pen strokes are netlab-ui's own; the viewer would draw them as boxes.
    freeShapeAnnotations: list(saved.freeShapeAnnotations).filter((shape) => shape.shapeType !== "freehand"),
    groupStyleAnnotations: list(saved.groupStyleAnnotations),
    viewerSettings: pick(record(saved.viewerSettings), VIEWER_LOOK),
  };
  return { yaml, annotations: JSON.stringify(annotations), hasInterfaces };
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escapeHtml = (value: string) => value.replace(/[&<>"]/g, (char) => ESCAPES[char]);

/** The attributes of a `<clab-topology>` element. */
export function embedAttributes(lab: EmbedLab, options: EmbedOptions): Record<string, string> {
  return {
    title: options.title,
    height: String(options.height),
    ...(options.theme === "auto" ? {} : { theme: options.theme }),
    "link-labels": options.linkLabels && lab.hasInterfaces ? "show-all" : "hide",
    // The YAML behind the diagram is a sketch of the lab, not something to deploy, so its panes stay hidden.
    toolbar: "false",
    footer: "false",
    controls: "true",
    "hover-cards": "true",
    zoom: "false",
    ...(options.nodeDrag ? { "node-drag": "true" } : {}),
    annotations: lab.annotations,
  };
}

/** The HTML to paste into a page; `viewerPath` is where that site serves the viewer's files. */
export function embedSnippet(lab: EmbedLab, options: EmbedOptions, viewerPath: string): string {
  const base = escapeHtml(viewerPath.trim().replace(/\/+$/, "") || "viewer");
  const attributes = Object.entries(embedAttributes(lab, options)).map(([name, value]) => `${name}="${escapeHtml(value)}"`).join(" ");
  return `<link rel="stylesheet" href="${base}/component.css">
<script type="module" src="${base}/component.mjs"></script>
<clab-topology ${attributes}>
<pre>${escapeHtml(lab.yaml.trimEnd())}</pre>
</clab-topology>
`;
}

/** A page with nothing but the diagram. */
export function embedPage(lab: EmbedLab, options: EmbedOptions): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(options.title)}</title>
<style>:root { color-scheme: ${options.theme === "auto" ? "light dark" : options.theme}; } body { margin: 2rem auto; max-width: 1100px; padding: 0 1rem; font-family: system-ui, sans-serif; }</style>
</head>
<body>
${embedSnippet(lab, options, "viewer")}</body>
</html>
`;
}
