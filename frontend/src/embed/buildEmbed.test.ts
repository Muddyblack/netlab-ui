import assert from "node:assert/strict";
import { test } from "node:test";
import { parse } from "yaml";

import { buildEmbedLab, embedSnippet, type EmbedOptions } from "./buildEmbed.ts";

const options: EmbedOptions = { title: 'A "lab" <1>', theme: "auto", height: 460, linkLabels: true, nodeDrag: false };
const node = (id: string, data: Record<string, unknown> = {}) =>
  ({ id, type: "topology-node", position: { x: 1.4, y: 2.6 }, data: { role: "pe", device: "frr", ...data } });
const link = { source: "r1", target: "r2", data: { sourceEndpoint: "eth1", targetEndpoint: "eth2" } };

test("a lab becomes names, devices, links and layout", () => {
  const lab = buildEmbedLab("demo", [node("r1"), node("r2"), { ...node("text"), type: "free-text-node" }], [link], "");
  assert.deepEqual(parse(lab.yaml), {
    name: "demo",
    topology: { nodes: { r1: { kind: "frr" }, r2: { kind: "frr" } }, links: [{ endpoints: ["r1:eth1", "r2:eth2"] }] },
  });
  assert.deepEqual(JSON.parse(lab.annotations).nodeAnnotations[0], { icon: "pe", id: "r1", position: { x: 1, y: 3 } });
  assert.equal(lab.hasInterfaces, true);
});

test("nothing private leaves with it", () => {
  const annotations = JSON.stringify({
    nodeAnnotations: [{ id: "r1", icon: "spine", geoCoordinates: { lat: 1, lng: 2 }, secret: "s3cret" }],
    scriptButtonAnnotations: [{ id: "b", command: "s3cret" }],
    customNodes: [{ name: "s3cret" }],
    freeShapeAnnotations: [{ id: "a", shapeType: "freehand" }, { id: "b", shapeType: "circle" }],
  });
  const secrets = { env: { PASSWORD: "s3cret" }, binds: ["/s3cret:/x"], extraData: { netlabAttrs: { key: "s3cret" } } };
  const lab = buildEmbedLab("demo", [node("r1", secrets), node("r2")], [link], annotations);
  const html = embedSnippet(lab, options, "viewer");
  assert.doesNotMatch(html, /s3cret|geoCoordinates/);
  const kept = JSON.parse(lab.annotations);
  assert.equal(kept.nodeAnnotations[0].icon, "spine");
  assert.deepEqual(kept.freeShapeAnnotations.map((shape: { id: string }) => shape.id), ["b"]);
});

test("labels are hidden while interfaces have no names", () => {
  const lab = buildEmbedLab("demo", [node("r1"), node("r2")], [{ source: "r1", target: "r2" }], "not json");
  assert.equal(lab.hasInterfaces, false);
  assert.match(embedSnippet(lab, options, ""), /link-labels="hide"/);
});

test("the snippet escapes what it is given", () => {
  const lab = buildEmbedLab("</pre><script>", [], [], "");
  const html = embedSnippet(lab, options, '/a"b/');
  assert.match(html, /title="A &quot;lab&quot; &lt;1&gt;"/);
  assert.match(html, /src="\/a&quot;b\/component.mjs"/);
  assert.equal(html.match(/<script/g)?.length, 1);
});
