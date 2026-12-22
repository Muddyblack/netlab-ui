# Lab guides

A lab guide is a Markdown file next to the topology that walks someone through the lab, step by step. Its code blocks run on
the lab's nodes, and **Check my work** proves each step with the lab's own `netlab validate` tests.

The guide has the topology's name and ends in `.guide.md`:

```text
topology.yml
topology.guide.md
```

A lab with a guide opens on the **Guide** tab of the side panel. For a lab without one, that tab offers **Create guide**
(unlock the lab first): it writes a first guide with the lab's own nodes and tests and opens it in the editor. Ctrl+P has
*Lab guide* and *Edit the lab guide*. The tab reloads when the file changes, whichever editor you use.

## An example

````markdown
---
title: OSPF in ten minutes
duration: 10m
---

Two routers, one link: [r1](node:r1) and [r2](node:r2).

## Look around

```text exec=r1,r2
show ip ospf neighbor
```

## Announce another prefix

```text terminal=r2
vtysh
configure terminal
interface lo
ip address 10.99.99.2/32
```

```check
ospf_adj
extra_prefix
hint: Is the new address in an OSPF area?
```
````

## Writing a guide

- **Front matter** between `---` lines can set the `title` and the `duration`.
- **Steps**: each `##` heading starts one. Text before the first step is the introduction.
- **Node links**: `[r1](node:r1)` centers the canvas on the node.
- **Code blocks** are copied, run, typed or checked, depending on the words after the opening fence:

| Fence | What the reader gets |
| --- | --- |
| ` ```text ` | **Copy** |
| ` ```text exec=r1,r2 ` | **Run**: one command on each node, with the answers under the block. As in [Run a command on many nodes](features.md#run-a-command-on-many-nodes), `show …` goes to the device's CLI and everything else to its shell. |
| ` ```text terminal=r1 ` | **Send**: opens the node's shell (or uses the open one) and types the lines into it. |
| ` ```check ` | **Check my work**: runs the named tests |

Run and Send ask before the first time, because a guide may come from someone else.

## Checks

A `check` block names tests of the topology's [`validate:`](https://netlab.tools/topology/validate/) block, one per line.
After them, `hint:` starts a hint that is shown when a check fails.

Only those tests run. The block is ticked off when all of them pass and never by hand; if a later check fails, the tick goes
away again. A step is done when all of its blocks are.

## Good to know

- Progress is kept in the reader's browser.
- The guide is copied with the lab by **Copy Lab to Workspace…**.
- The format is containerlab's [lab guide](https://srl-labs.github.io/containerlab-app/docs/guides/lab-guides/) plus the
  `check` block. On GitHub, or in any Markdown preview, a guide reads as ordinary Markdown.
- In VS Code, `terminal=` blocks can only be copied: shells there are VS Code's own terminals.
- [Guided exercises](features.md#guided-exercises) are the other way to teach with a lab: recorded canvas views to present,
  with the same checks. Use a guide for text the reader works through alone.
