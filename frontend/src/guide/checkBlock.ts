/** What a guide's ```check block holds: `netlab validate` tests and a hint. */
export interface GuideCheck {
  tests: string[];
  hint: string;
}

const HINT = /^hint:\s*(.*)$/i;

/**
 * Test names, one per line (commas and list dashes are fine too), then an
 * optional `hint:` that runs to the end of the block:
 *
 *     ospf_adjacency
 *     ping_h1_h2
 *     hint: Is OSPF running on the uplink?
 */
export function parseCheckBlock(code: string): GuideCheck {
  const tests: string[] = [];
  const hint: string[] = [];
  let inHint = false;
  for (const raw of code.split(/\r?\n/)) {
    const line = raw.trim();
    const start = inHint ? null : HINT.exec(line);
    if (start) {
      inHint = true;
      hint.push(start[1]);
    } else if (inHint) {
      hint.push(line);
    } else {
      tests.push(...line.replace(/^[-*]\s+/, "").split(",").map((name) => name.trim()).filter(Boolean));
    }
  }
  return { tests: [...new Set(tests)], hint: hint.join("\n").trim() };
}
