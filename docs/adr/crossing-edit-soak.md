# Crossing edits against designIQ

- Status: accepted
- Last reviewed: 2026-12-30

## Context

[Crossing edits](crossing-edits.md) merges a page edit that crossed a peer's change. The emulated
host of the browser specs measures our rule; only a real chain shows what designIQ's side does
with it (a refused pull, a save over a newer file), and that side changes outside this repository.

## Decision

A local command, `soak:real-chain` in `apps/vscode-plugin/test/soak/`, runs our extension,
designIQ's extension and Live Host and a scripted peer in one real VS Code, and counts lost and
reverted edits, wedges, blank canvases, stuck overlays, "File Modified Since" and dirty tabs per
scenario.

- **designIQ's code is an input.** A checkout plus a ref with pull requests merged locally, so a
  fix can be measured before designIQ merges it, and two states side by side. The soak never
  writes to designIQ's remote.
- **Local, not CI.** It needs designIQ's sources and a Node of designIQ's choice, and a run of the
  race band takes many minutes; a CI job would hold a copy of designIQ's build steps.
- **Every count is checked before it is trusted.** Each run first causes one refused edit, one
  notice and one "File Modified Since" and prints a detector that misses its own as blind. A count
  the run could not take is printed as "not measured", never as 0: a try that failed in the
  harness or a follow-up drag that could not be made keeps a criterion from reading "met". The race
  band counts only tries in which designIQ refused a pull, and criterion 4 needs 100 of them.
- **Only the edit as made counts as kept.** A drop that lands a part of the delta, further, the other
  way or off its axis, and a typed panel value that never reaches the room count as lost edits: the
  room then holds something other than what the user did, and "kept" would hide a broken carry.
- **The page times the peer's change**: it stamps the mutation that draws it and the next frame,
  and the offset to the runner's clock is measured before each try, as the two clocks drift;
  polling the canvas from the runner would add round trips to every sample.
- **The same element is played in both orders, and a loss is forced.** Both sides rename one
  task, a single line neither side can merge, where the peer must win and the user be told.
  Crossings of one line are too rare to time a notice 100 times, so peer first is forced through
  the page's import throttle. Ours first holds the peer's own connection, a peer with latency: a
  delayed write would see our rename and not cross it.
- **What a merge costs and why a text imports in full is read from our log, at info level.** Only
  real sessions tell how often the host tries an edit in parts, and VS Code drops debug lines
  unless the user raised the level before. The time covers the merges and gate runs of every
  attempt, which block the extension host, and not the write, which waits for VS Code. The lines
  name the file and element ids, never an element's name or a value.
- **A partial merge is forced too**, by one Delete of two unconnected elements, one of which the
  peer renamed: a shared move is one unit, and two gestures are two syncs.
- **The large model is written as our editor writes it**: `--fixture large-500` passes the
  500-node model of `scripts/perf/` once through bpmn-moddle with the Camunda descriptor, as
  `saveXML` does; raw, our first edit would rewrite nearly every task line.

## Costs

the soak builds our repository in the container on every run (about 1.5 minutes) and
designIQ per state. It reads designIQ's log texts, setting keys and build scripts, and VS Code's
log lines for a refused edit and a save error, so a change on either side breaks it until the
soak follows; the detector check makes that loud rather than silent. A refusal by VS Code carries
no extension id: designIQ's refusals are VS Code's refusals minus the ones our log names. Our log
names each of our refused writes: with a warning when the edit is dropped, with an info line when
it is merged. Specs build these lines, the merge's cost and the full import's reason with the
functions that write them, so a rewording fails there. A run without such a line reads "none logged".
The large fixture assumes moddle's output equals our webview's export; if a moddle extension of
the webview changes that, crossings on it read as losses until the fixture follows. It adds
`camunda-bpmn-moddle` (the core's version) to the extension's dev dependencies. The shown time
starts at the peer client's write, so it includes designIQ's line diff of the whole text. The
peer-first aim depends on the page's 300 ms import throttle: a change of the throttle turns it
into a miss, which the summary prints as such, never as a pass. A notice's delay rests on two
more clocks, each off by about 1 ms.

