# Spike #3037: merge crossing edits per element and property

Status: **parked** on 2026-12-15, not stopped. Every way measured is a no-go against lines frozen before the
first run. The element level may be reopened later. This folder keeps what a restart needs: the plan, the
readers' notes, the results, the analysis scripts and their summaries. The raw logs are not kept; the commands
below regenerate them.

Issues: [#3037](https://github.com/Miragon/bpmn-modeler/issues/3037) (results in its description),
epic [#2008](https://github.com/Miragon/bpmn-modeler/issues/2008). Branches are spike code and never merged.

## What the spike asked

Two people change the same element at the same time. Can both edits be kept, per element and property,
without a conflict? And can an undo of the own edit survive a peer's change? Stage A (whole-text sync) promises
neither. The frame was fixed before the spike: the host is the authority, no operational transformation of our
own, no second CRDT.

Three ways were measured:

- **Way 1**: merge on the host, per element, with the rules of `libs/bpmn-merge` and a rule of its own that
  never asks. It runs only where today's line merge refuses.
- **Way 2**: apply again on the page. After the peer's text is imported, the page replays its committed edits
  through the modeling API. The host drops a crossed write (the drop host).
- **Composite**: Way 2 behind today's line merge. The host runs the line merge and its gate. The page replays
  only when the host refused one of its syncs.

The go and no-go lines are in `plan.md` section 5 and in the description of #3037.

## Verdicts

Counts are small / gateway / lanes. Lanes has the structure of small, so there are two independent models.
"Today" is `ourHost`, the line merge on main. Full tables and audit corrections: #3037 and the results files.

| Line (go / no-go) | Today | Way 1 | Way 2 | Composite |
|---|---|---|---|---|
| Both kept, task, different properties (100 % / below 90 %) | 75 / 78 / 75 % | 100 % | 75.0 / 72.2 / 75.0 % | 100 % |
| Both kept, event, gateway or flow (90 % / below 75 %) | 36 / 17 / 36 % | 72.7 / 66.7 / 72.7 % | 90.9 / 90.5 / 90.9 % | 95.5 / 90.5 / 95.5 % |
| Same property: the peer wins, told | since #3156: 21/21, 35/35, 21/21 | 7 / 9 / 7 mixed, from the line merge in front (before #3156) | 21/21, 35/35, 21/21 | 21/21, 35/35, 21/21 |
| Different elements: no change against today | reference | 0 / 13 / 0 rows where the peer loses a value | 208 / 529 / 206 rows lose a local edit | gateway: 19 rows worse |
| Cost at 500 / 2000 nodes | n/a | host merge p95 535-3532 / 2420-3690 ms (go 300 / 1000) | longest task p95 139-145 / 478-529 ms (go 150 / 500); replay 2.3 ms | not measured (no replay ran in the timed runs) |
| Every result opens | 0 warnings | 0 warnings | 0 warnings | 0 warnings |
| Undo after a peer's change: 0 reverted peers | n/a | 0, but 701-704 ms at 500 nodes | 0 in 2637 probes | 0 in 28 / 88 / 28 probes |
| Hard gate: no silent loss | 18 / 14 / 18 route mixes untold | fails | fails, strictly read (2 / 14 / 2 peer labels, 2 / 0 / 2 local label moves) | fails (as Way 2, plus 2 local route wins and 9 misleading notices on gateway) |
| Hard gate: no reverted peer | | fails (gateway, move against move) | holds | holds |
| **Verdict** | | **no-go** | **no-go** | **no-go** |

The composite also needs a protocol no host has: a verdict per page sync and an "applied through"
acknowledgement. #3037 lists what a conditional go would need, none of it sized.

To reopen: start from a sized design for the replay's layout behaviour (#3037 follow-up 10) and the verdict
protocol. The order #3037 proposes: follow-up 10, then one protocol issue with its ADR, then follow-up 7 (the
kernel replay).

## Branches

| Branch | Head | Holds |
|---|---|---|
| `spike-3037/harness` | f88426493 | The measuring harness on main 2c2e685f0: the pairs on three models (small, gateway, lanes), the new pair kinds, the per-property check (`apps/bpmn-webview/src/testing/propertyOutcomes.ts`), page strategies in `peerChangeCrossingSim.browser.spec.ts`. |
| `spike-3037/way1-host-merge` | a317de43c | The harness plus Way 1: `libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnElementMerge.ts`, `domain/crossingElementPolicy.ts`, `domain/elementTextMerge.ts`, the cost bench `BpmnElementMerge.cost.spec.ts`, 3 export lines in `libs/bpmn-merge/src/index.ts`, the `elementMerge` and `elementOnly` strategies. |
| `spike-3037/way2-reapply` | c514c85ee | The harness plus Way 2: the kernel replay in `packages/bpmn-modeler/src/kernel/` (`domain/localEditStep.ts`, `domain/localEditHistory.ts`, `service/localEditRecorder.ts`, `service/localEditReplay.ts`, `service/localEditValues.ts`), the block bench `packages/bpmn-modeler/src/localEditReplayBlock.browser.spec.ts`, the `pageReplay` and `pageRecipe` strategies. |
| `spike-3037/way2-composite` | this branch | `way2-reapply` with main 9d8db89be merged (#3152, #3156), the composite strategies (`pageReplayBehindLineMerge`, `pageLineMergeOnly`, `pageReplayEveryImportBehindLineMerge`), the verdict wait in the emulated host, the core merge in the emulator (`apps/bpmn-webview/src/testing/coreCrossingEditMerge.ts`), and this folder. |

Only this branch holds this folder. The other three stay as they were measured. Way 1 is on its own branch
only; this branch does not contain it.

## Files

Results (newest first):

| File | What |
|---|---|
| `results-composite-block.md` | The composite block as posted in #3037. |
| `results-composite-final.md` | The composite rerun after #3152 and #3156 (daec6fb58), with every check and command. |
| `results-composite.md` | The composite baseline before #3152 and #3156 (833b00dd2), with the audit corrections. |
| `c-logs/results-composite-before-audit.md` | The same file before the audit. |
| `results-block-final.md` | The Way 1 and Way 2 block as posted in #3037. `results-block.md` is the draft before #3147 and #3148 were filed. |
| `results-way1.md` | Way 1: build, Node bench, pairs, undo as a revert merge, audit. |
| `results-way2.md` | Way 2: red and green runs, block bench, pairs, timed runs, undo probe, audit. |
| `results-harness.md` | The harness: what it checks, the before/after proof, how a way plugs in. |

Plan and notes (read before the first run, nothing run):

| File | What |
|---|---|
| `plan.md` | The prototype plan, the frozen lines (section 5) and the day gates. |
| `notes-merge-lib.md` | `libs/bpmn-merge` as a host merge (Way 1). |
| `notes-reapply.md` | Applying an edit again through bpmn-js (Way 2). |
| `notes-harness.md` | How to measure: the crossing simulation and its gaps. |
| `notes-undo.md` | Undo across a peer's change. |
| `notes-designiq.md` | designIQ's side: Yjs, its bindings, what only designIQ can answer. |

Scripts:

| File | Reads | Writes |
|---|---|---|
| `pairs-q1.py` | `PEER_PAIRS_RESULT` lines, any strategy | Q1 sets D and S, different-element misplaced, Q3 |
| `w1-pairs.py` | the same, Way 1 strategies | Q1, Q3, notices, silent loss, reverted peers, Q5 (Way 1b) |
| `w2-replay-q1.py` | the same, a page strategy | replay outcome per kind, Q5 undo probe |
| `composite-q1.py` | the same, composite and proof | the harness proof, the composite split by host verdict, hard gates |
| `different-vs-ourhost.py` | the same | every different-element row against today, by what changed |
| `w2-timed-summary.py` | `PEER_SIM_RESULT` lines of a timed run | Q2 per configuration: crossings, longest task, losses, re-crossings |
| `c3-pairs-run.sh`, `c3-timed-run.sh` | | the composite's final pairs and timed runs (into `c3-logs/`) |
| `c2-pairs-run.sh`, `c2-timed-run.sh` | | the composite baseline at 833b00dd2 (into `c-logs/c2-*`), kept as run |
| `c-timed-run.sh` | | the first, racing composite (replay at every import), kept as run |
| `w2-timed-run.sh` | | Way 2's block bench run 3 and timed runs (into `w2-logs/`) |
| `designiq-yjs-experiment.mts` | | the Yjs character-merge experiment in `notes-designiq.md` |

Summaries: each `*.txt` is the output of one script or one test run. `results-*.md` names the command behind
each. The folders are by run: `h-logs/` harness, `w1-logs/` Way 1, `w2-logs/` Way 2, `c-logs/` composite
baseline (first run and `c2-*`), `c3-logs/` composite final. Top level: `w1-bench-raw.txt` (Way 1 Node bench),
`w2-bench-run1.txt` and `w2-bench-run2.txt` (Way 2 block bench), `w2-red-*.txt` (red runs before Way 2's code),
`w2-workspace-test-*.txt` (`@miragon/bpmn-modeler` test with coverage on `way2-reapply`).

Absolute paths of the spike's temporary folders were replaced in the notes and summaries:
`spike-3037/` for this folder, `<checkout of spike-3037/...>` for a worktree of that branch, `$SPIKE_LOCK` for
the lock. Nothing else in them was changed.

## Rerun

The raw logs are regenerated, not kept. `.gitignore` here keeps new `*.log` and `*.jsonl` out of Git.

Setup. Each way runs in a checkout of its own branch. The scripts and the analyses live only on this branch:

```sh
git fetch origin
git worktree add ../spike-harness spike-3037/harness            # or way1-host-merge, way2-reapply
corepack yarn install                                           # in each checkout
SPIKE=$PWD/spike-3037                                           # in the checkout of spike-3037/way2-composite
```

Variables of the shell scripts:

| Variable | Default | Meaning |
|---|---|---|
| `SPIKE_WT` | this repository (`w2-timed-run.sh`: required) | the checkout the tests run in |
| `SPIKE_LOCK` | `${TMPDIR:-/tmp}/spike-3037-soak.lock` | a directory lock, so two timed runs never overlap |
| `SPIKE_NODE_BIN` | `$HOME/.nvm/versions/node/v22.23.2/bin` | prepended to `PATH` when it exists |

Timed runs and benches need an otherwise idle machine. The lock only keeps other spike runs out. Load
averages were 2-6 during the spike; the results files give them per run.

A pairs log becomes result lines with:

```sh
extract() { grep PEER_PAIRS_RESULT "$1" | sed 's/^.*PEER_PAIRS_RESULT /PEER_PAIRS_RESULT /'; }
```

### Harness: today's strategies (`spike-3037/harness`)

```sh
VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > $SPIKE/h-logs/pairs-after-final.log 2>&1
extract $SPIKE/h-logs/pairs-after-final.log > $SPIKE/h-logs/pairs-after-final.jsonl
command python3 $SPIKE/pairs-q1.py $SPIKE/h-logs/pairs-after-final.jsonl > $SPIKE/h-logs/pairs-after-final-q1.txt
corepack yarn vitest run --project bpmn-webview apps/bpmn-webview/src/testing/    # the harness's own specs
```

About 5 minutes. Add `VITE_PEER_SIM_PAIR_MODELS=small` for one model.

### Way 1 (`spike-3037/way1-host-merge`)

```sh
# Q1, Q3, Q5: pairs, no lock, about 6 minutes
VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > $SPIKE/w1-logs/pairs-all.log 2>&1
extract $SPIKE/w1-logs/pairs-all.log > $SPIKE/w1-logs/pairs-all.jsonl
command python3 $SPIKE/w1-pairs.py $SPIKE/w1-logs/pairs-all.jsonl ourHost,elementMerge,elementOnly > $SPIKE/w1-logs/pairs-all-w1.txt

# Q2: Node bench of the host merge at 500 and 2000 nodes, under the lock
ELEMENT_MERGE_COST=1 corepack yarn vitest run --project modeler-core --silent=false \
  libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnElementMerge.cost.spec.ts -t "on the" > $SPIKE/w1-bench-raw.txt 2>&1

# Q5: undo as a revert merge, under the lock (ELEMENT_MERGE_UNDO lines)
ELEMENT_MERGE_COST=1 corepack yarn vitest run --project modeler-core --silent=false \
  libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnElementMerge.cost.spec.ts -t "undo as a revert merge" \
  > $SPIKE/w1-logs/q5-undo-bench.log 2>&1
```

### Way 2 (`spike-3037/way2-reapply`)

```sh
# Q1, Q3, Q5: pairs under the drop host, no lock
VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' corepack yarn vitest run --project bpmn-webview-browser --silent=false \
  apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > $SPIKE/w2-logs/pairs-all-drop.log 2>&1
extract $SPIKE/w2-logs/pairs-all-drop.log > $SPIKE/w2-logs/pairs-all-drop.jsonl
command python3 $SPIKE/pairs-q1.py $SPIKE/w2-logs/pairs-all-drop.jsonl ourHost,pageReplay,pageRecipe > $SPIKE/w2-logs/pairs-all-drop-q1.txt
command python3 $SPIKE/w2-replay-q1.py $SPIKE/w2-logs/pairs-all-drop.jsonl > $SPIKE/w2-logs/pairs-all-drop-replay.txt
# The same with VITE_PEER_SIM_PAIRS_HOST_MERGE=1 gives pairs-all-merge-*. That run is not valid: the page
# strategy's direct importXML gives the host a wrong base (results-way2.md).

# Q2: block bench (run 3) and timed runs, drop and merge host, under the lock
SPIKE_WT=<checkout of spike-3037/way2-reapply> zsh $SPIKE/w2-timed-run.sh
command python3 $SPIKE/w2-timed-summary.py $SPIKE/w2-logs/timed-drop.log > $SPIKE/w2-logs/timed-drop-summary.txt
command python3 $SPIKE/w2-timed-summary.py $SPIKE/w2-logs/timed-merge.log > $SPIKE/w2-logs/timed-merge-summary.txt

# Block bench alone (w2-bench-run1.txt, w2-bench-run2.txt), under the lock
VITE_REPLAY_BLOCK=1 corepack yarn workspace @miragon/bpmn-modeler vitest run --project bpmn-modeler-browser --silent=false \
  src/localEditReplayBlock.browser.spec.ts > $SPIKE/w2-bench-run1.txt 2>&1

# The kernel's specs and the workspace gate (w2-workspace-test-*.txt)
corepack yarn workspace @miragon/bpmn-modeler test > $SPIKE/w2-workspace-test-2.txt 2>&1
```

### Composite (this branch)

```sh
zsh spike-3037/c3-pairs-run.sh      # five processes, about 30 minutes, writes c3-logs/pairs-*.log and pairs-all.jsonl
J=spike-3037/c3-logs/pairs-all.jsonl
command python3 spike-3037/composite-q1.py $J > spike-3037/c3-logs/pairs-all-composite.txt
command python3 spike-3037/pairs-q1.py $J ourHost,ourHostUngated,pageReplayBehindLineMerge,pageLineMergeOnly,pageReplay \
  > spike-3037/c3-logs/pairs-all-q1.txt
command python3 spike-3037/different-vs-ourhost.py $J > spike-3037/c3-logs/pairs-all-different.txt
command python3 spike-3037/different-vs-ourhost.py $J pageReplay > spike-3037/c3-logs/pairs-all-different-pagereplay.txt
command python3 spike-3037/w2-replay-q1.py $J pageReplayBehindLineMerge > spike-3037/c3-logs/pairs-all-composite-replay.txt
command python3 spike-3037/w2-replay-q1.py $J pageReplay > spike-3037/c3-logs/pairs-all-pagereplay-replay.txt

zsh spike-3037/c3-timed-run.sh      # under the lock, about 21 minutes; writes c3-logs/timed-composite-onrefusal{.log,-summary.txt}
```

Before reading any composite number, check in `pairs-all-composite.txt` that the proof reads 841 / 2209 / 841
and that the replay-on-refusal check shows 0 violations. After main moves, merge main into this branch first
(`results-composite-final.md`, "How to rerun after main moves").

The `c2-*` and `c-*` scripts reproduce the earlier composite runs. At this branch's head they run the current
code, not the code they measured (833b00dd2 for `c2-*`, the racing composite before it for `c-*`).

### designIQ experiment

`designiq-yjs-experiment.mts` does not run from this repository alone. It imports designIQ's
`packages/live-client/src/text-diff.ts` (designIQ origin/main 3c55d95) as `./text-diff.ts` and needs `yjs`
13.6.33. Put both beside it and run it with a Node that strips TypeScript types.

## Left out

Raw `.log` and `.jsonl` files and nothing over 1 MB, about 1.3 GB in all. They stay in the spike's local
temporary folder until it is cleaned, and the commands above regenerate them. Every number in the results files
was read from them; the summaries here are their analysed form. Two small files hold numbers that no summary
here repeats in full: `w1-logs/q5-undo-bench.jsonl` (Way 1b undo timings, quoted in `results-way1.md`) and
`w2-logs/bench-run3.log` (Way 2 block bench run 3, quoted in `results-way2.md`).

| File | Size |
|---|---|
| `c-install.log` | 4.1 KB |
| `c-logs/c2-pairs-all.jsonl` | 9.5 MB |
| `c-logs/c2-pairs-driver.log` | 0.3 KB |
| `c-logs/c2-pairs-gateway-composite.log` | 63.4 MB |
| `c-logs/c2-pairs-gateway-proof.log` | 61.4 MB |
| `c-logs/c2-pairs-lanes.log` | 27.7 MB |
| `c-logs/c2-pairs-sl.jsonl` | 3.1 MB |
| `c-logs/c2-pairs-small.log` | 27.8 MB |
| `c-logs/c2-timed-driver.log` | 0.2 KB |
| `c-logs/pairs-all.jsonl` | 11.4 MB |
| `c-logs/pairs-gateway-composite.jsonl` | 3.2 MB |
| `c-logs/pairs-gateway-composite.log` | 62.9 MB |
| `c-logs/pairs-gateway-replay-proof.jsonl` | 4.2 MB |
| `c-logs/pairs-gateway-replay-proof.log` | 65.5 MB |
| `c-logs/pairs-gateway.log` | 174.3 KB |
| `c-logs/pairs-small-lanes.jsonl` | 4.0 MB |
| `c-logs/pairs-small-lanes.log` | 58.2 MB |
| `c-logs/pairs-small.jsonl` | 2.0 MB |
| `c-logs/proof-small.jsonl` | 1.3 MB |
| `c-logs/proof-small.log` | 24.9 MB |
| `c-logs/timed-composite-onrefusal.log` | 2.3 MB |
| `c-logs/timed-composite.log` | 2.3 MB |
| `c-logs/timed-driver.log` | 0.2 KB |
| `c-logs/timed-smoke.log` | 150.2 KB |
| `c3-logs/check-kernel.log` | 23.7 KB |
| `c3-logs/check-testing.log` | 23.7 KB |
| `c3-logs/check-tsc.log` | 0.1 KB |
| `c3-logs/install.log` | 2.8 KB |
| `c3-logs/pairs-all.jsonl` | 16.1 MB |
| `c3-logs/pairs-driver.log` | 0.3 KB |
| `c3-logs/pairs-gateway-composite.log` | 64.0 MB |
| `c3-logs/pairs-gateway-proof.log` | 61.7 MB |
| `c3-logs/pairs-gateway-replay.log` | 60.5 MB |
| `c3-logs/pairs-lanes.log` | 29.1 MB |
| `c3-logs/pairs-small.log` | 29.6 MB |
| `c3-logs/timed-composite-onrefusal.log` | 2.4 MB |
| `c3-logs/timed-driver.log` | 0.2 KB |
| `h-logs/pairs-after-final.jsonl` | 5.6 MB |
| `h-logs/pairs-after-final.log` | 118.5 MB |
| `h-logs/pairs-before.jsonl` | 260.6 KB |
| `h-logs/pairs-before.log` | 8.6 MB |
| `h-logs/timed-medium500-seed1-20s.log` | 127.8 KB |
| `h-logs/timed-small-seed1-20s.log` | 135.5 KB |
| `w1-logs/pairs-all.jsonl` | 8.0 MB |
| `w1-logs/pairs-all.log` | 129.1 MB |
| `w1-logs/pairs-small-try.log` | 28.7 MB |
| `w1-logs/q4-diff-test.log` | 2.9 KB |
| `w1-logs/q4-merge-test.log` | 6.6 KB |
| `w1-logs/q5-undo-bench.jsonl` | 4.3 KB |
| `w1-logs/q5-undo-bench.log` | 30.0 KB |
| `w2-logs/bench-run3.log` | 4.2 KB |
| `w2-logs/gate-specs.log` | 22.6 KB |
| `w2-logs/pairs-all-drop.jsonl` | 7.3 MB |
| `w2-logs/pairs-all-drop.log` | 122.6 MB |
| `w2-logs/pairs-all-merge.jsonl` | 7.3 MB |
| `w2-logs/pairs-all-merge.log` | 126.7 MB |
| `w2-logs/pairs-small-drop.log` | 27.8 MB |
| `w2-logs/pairs-small-merge-noreplay.jsonl` | 1.6 MB |
| `w2-logs/pairs-small-merge-noreplay.log` | 29.0 MB |
| `w2-logs/timed-driver.log` | 0.3 KB |
| `w2-logs/timed-drop.log` | 4.1 MB |
| `w2-logs/timed-merge.log` | 2.4 MB |
| `w2b-install.log` | 2.8 KB |
