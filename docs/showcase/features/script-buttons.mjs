import fs from "node:fs";
import path from "node:path";

export default {
  id: "script-buttons",
  title: "Run scripts from canvas buttons",
  summary: "Place action buttons on the canvas to run host scripts with confirmation, live output, and SHA-256 trust checks.",
  lab: "fabric",
  state: "any",
  async run(s) {
    const annotationsPath = path.join(s.workspace, "fabric", "topology.yml.annotations.json");
    const original = fs.readFileSync(annotationsPath, "utf8");
    const parsed = JSON.parse(original);
    parsed.scriptButtonAnnotations = [
      ...(parsed.scriptButtonAnnotations ?? []),
      {
        id: "btn-check-fabric",
        label: "Check Topology",
        position: { x: 860, y: 140 },
        script: "echo '=== Fabric summary ==='\nhead -n 20 topology.yml\necho 'Done.'",
        output: "dialog",
        icon: "play",
      },
    ];
    fs.writeFileSync(annotationsPath, `${JSON.stringify(parsed, null, 2)}\n`);
    try {
      await s.openLab("fabric");
      await s.say("Click an action button on the canvas");
      await s.shot("canvas", undefined, {
        alt: "A Check Topology script button placed on the fabric canvas",
      });
      await s.click(s.page.getByRole("button", { name: "Check Topology" }).first());
      await s.until(s.page.getByRole("dialog"));
      await s.say("Review the script and confirm before running");
      await s.shot("confirm", undefined, {
        alt: "The script confirmation dialog showing the script source and SHA-256 trust check",
      });
      await s.click(s.page.getByRole("button", { name: /^Run/i }));
      await s.wait(1200);
      await s.shot("output", undefined, {
        hero: true,
        alt: "The script output dialog showing stdout and exit status",
      });
    } finally {
      fs.writeFileSync(annotationsPath, original);
    }
  },
};
