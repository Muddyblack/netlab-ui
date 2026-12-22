import assert from "node:assert/strict";
import { test } from "node:test";

import { parseCheckBlock } from "./checkBlock.ts";
import { guideFileName, guideTemplate } from "./guideTemplate.ts";

test("a check block lists tests, then an optional hint", () => {
  assert.deepEqual(parseCheckBlock("ospf_adj\n- ping_h1, ping_h2\nospf_adj\n\nhint: Look at the uplink.\nIs OSPF on?"), {
    tests: ["ospf_adj", "ping_h1", "ping_h2"],
    hint: "Look at the uplink.\nIs OSPF on?",
  });
  assert.deepEqual(parseCheckBlock(""), { tests: [], hint: "" });
});

test("the guide is named after the topology", () => {
  assert.equal(guideFileName("topology.yml"), "topology.guide.md");
  assert.equal(guideFileName("lab.v2.yaml"), "lab.v2.guide.md");
  assert.equal(guideFileName("notes.txt"), undefined);
});

test("a new guide uses the lab's own router and validate test", () => {
  const nodes = [{ name: "h1", kind: "linux" }, { name: "r1", kind: "frr" }];
  const guide = guideTemplate("My lab", nodes, "validate:\n  ping:\n    nodes: [h1]\n");
  assert.match(guide, /```text exec=r1\nshow ip route\n```/);
  assert.match(guide, /```text terminal=r1\n/);
  assert.match(guide, /```check\nping\nhint: /);
  assert.doesNotMatch(guideTemplate("My lab", nodes, "nodes: [h1"), /```check/);
  assert.doesNotMatch(guideTemplate("Empty", [], ""), /exec=/);
});
