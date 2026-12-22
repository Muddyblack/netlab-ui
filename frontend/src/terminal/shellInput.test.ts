import assert from "node:assert/strict";
import { test } from "node:test";

import { connectShellInput, typeIntoShell } from "./shellInput.ts";

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

test("text waits for the shell's prompt, then goes straight in", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const sent: string[] = [];
  typeIntoShell("s", "r1", "conf t\nhostname x\n");
  const shell = connectShellInput("s", "r1", (bytes) => sent.push(decode(bytes)));
  t.mock.timers.tick(5000);
  assert.deepEqual(sent, []);
  shell.onOutput();
  t.mock.timers.tick(300);
  shell.onOutput();
  t.mock.timers.tick(300);
  assert.deepEqual(sent, []);
  t.mock.timers.tick(200);
  assert.deepEqual(sent, ["conf t\rhostname x\r"]);
  typeIntoShell("s", "r1", "end");
  assert.deepEqual(sent, ["conf t\rhostname x\r", "end\r"]);
  shell.close();
});

test("a shell that opens much later does not get old text, nor another lab's", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const sent: string[] = [];
  typeIntoShell("s", "r2", "reload");
  typeIntoShell("other", "r2", "ls");
  t.mock.timers.tick(61_000);
  const shell = connectShellInput("s", "r2", (bytes) => sent.push(decode(bytes)));
  shell.onOutput();
  t.mock.timers.tick(500);
  assert.deepEqual(sent, []);
  shell.close();
});
