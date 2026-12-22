import { parse } from "yaml";

const DOCS_URL = "https://github.com/Muddyblack/netlab-ui/blob/main/docs/lab-guides.md";
const HOST_DEVICES = new Set(["linux", "none"]);

/** `topology.yml` → `topology.guide.md`; the backend (services/guide.py) names it the same way. */
export function guideFileName(topologyFileName: string): string | undefined {
  return /\.ya?ml$/i.test(topologyFileName) ? topologyFileName.replace(/\.ya?ml$/i, ".guide.md") : undefined;
}

/** The names of the lab's `validate:` tests, as its YAML has them. */
function validationTests(yamlContent: string): string[] {
  try {
    const tests: unknown = (parse(yamlContent) as { validate?: unknown } | null)?.validate;
    return tests && typeof tests === "object" && !Array.isArray(tests) ? Object.keys(tests) : [];
  } catch {
    return [];
  }
}

const fence = (info: string, code: string) => `\`\`\`${info}\n${code}\n\`\`\``;

/** A first guide with the lab's own nodes and tests: every kind of block once, ready to edit. */
export function guideTemplate(labName: string, nodes: readonly { name: string; kind?: string }[], yamlContent: string): string {
  const router = nodes.find((node) => node.kind && !HOST_DEVICES.has(node.kind)) ?? nodes[0];
  const [test] = validationTests(yamlContent);
  const parts = [
    `---\ntitle: ${JSON.stringify(labName.trim() || "Lab guide")}\nduration: 15m\n---`,
    "Say what this lab is about and what the reader will do in it.",
    `Each \`##\` heading starts a step. How to write the blocks: [lab guides](${DOCS_URL}).`,
  ];
  if (!router) return [...parts, "## First step", "Add nodes to the topology, then run commands on them from here.", ""].join("\n\n");
  const command = router.kind && !HOST_DEVICES.has(router.kind) ? "show ip route" : "ip route";
  parts.push(
    "## Look around",
    `Run a command on [${router.name}](node:${router.name}) and read the answer here:`,
    fence(`text exec=${router.name}`, command),
    "## Do the work",
    `Open a shell on [${router.name}](node:${router.name}) and type into it:`,
    fence(`text terminal=${router.name}`, "hostname"),
  );
  if (test) {
    parts.push(
      "## Check your work",
      "This runs the lab's `netlab validate` tests:",
      fence("check", `${test}\nhint: What should the reader look at when this fails?`),
    );
  }
  return `${parts.join("\n\n")}\n`;
}
