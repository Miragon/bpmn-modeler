# Spike #3037: Way 2 behind today's line merge (the composite), baseline on current main

Branch `spike-3037/way2-composite` (pushed), worktree <checkout of spike-3037/way2-composite>,
from `origin/spike-3037/way2-reapply` (c514c85ee) with origin/main 27b0f1dad merged (signed merge cf0136b3f,
no conflict). This is the baseline before #3147 and #3148 are fixed. The frozen lines of #3037 are used
unchanged. Spike code, never merged.

Commits (all signed, pushed):

- cf0136b3f chore: merge origin/main into the way 2 composite branch
- 46e2e9c6f test(bpmn-webview): measure the replay behind the core's line merge in the pairs
- d3414aa86 test(bpmn-webview): score a page strategy's row against the edit the page made
- 4473a6ae1 test(bpmn-webview): give the pairs four hours for three page strategies on the gateway model
- 833b00dd2 test(bpmn-webview): replay behind the line merge only after the host refused the crossed sync
  (audit fix, see "Audit corrections" below)

## Audit corrections (2026-12-15 afternoon)

An audit found two problems. Both were checked here against the raw rows and both hold. Every number this file
gives for the composite now comes from the corrected run (c-logs/c2-*), and changed numbers are marked
**(corrected)**. The first run's files stay in c-logs/ (pairs-all*, timed-composite*), and the file as it was
before the audit is c-logs/results-composite-before-audit.md.

**(b) The replay was not gated on a refusal.** The composite ran the product's `CrossingEditMerge`,
`BpmnCrossingEditRules` and `ModdleBpmnTextParser` (this part holds). But `pageReplayBehindLineMerge` left the
kernel's replay on for every import. Whether it acted depended on whether the page's import throttle folded P
and the merged push. Checked on the first run's rows (`composite-q1.py`, "replay-on-refusal check"): the replay
acted (dropped a step with a page `localEdit` loss) on **9 / 9 / 8** rows the host had merged (small / lanes /
gateway). Those rows produced the misleading "a peer changed that route" notices. In the first timed run at 500
nodes the host dropped **0** syncs in all 10 seeds (`dropReasons {}`, `syncs dropped 0` in the extended
summary), yet the replay applied 19 steps. So the reported "0 of 19 re-crossings" counted replays that raced a
merge the host had already made, and none of them followed a refusal.

Fix (833b00dd2), the meaning of plan.md section 5 Q2, "line merge first, replay on refusal":
- The emulated host can answer every page sync before it pushes a text (`answerSyncsBeforePushing`). While a page
  sync is on its way or being merged, it holds the push. Once every sync is answered, it pushes the text the
  document then holds: the merged text, or P after a refusal. This stands for a page that waits for its syncs'
  verdict before it imports. No host sends such a verdict today, so it is a protocol cost of the composite, like
  the "applied through" field.
- The page replays only when the host refused one of its syncs since the previous import (`replayOnRefusal` in the
  spec, through the kernel's spike-only `localEdit.replay` switch). Otherwise the window is discarded, because
  the imported text already holds the merged edit.
- `pageLineMergeOnly` (the proof) keeps the same verdict wait with the replay off, so the proof and the composite
  differ only in the replay.
- The first composite stays in the spec as `pageReplayEveryImportBehindLineMerge` (not rerun).
- Timed runs: `VITE_PEER_SIM_REPLAY_ON_REFUSAL=1` applies the same gate. Each result records `replay.onRefusal`
  and the gate's decisions (`replay.gate`).
- Corrected timed runs: at 500 nodes the host refused 0 syncs, so the gate skipped every import (545) and no
  replay ran. The re-crossing rate is **not measured** (0 of 0), and the first run's "0 of 19, go" is
  withdrawn. On small: 5 refusals, 5 gated replays, 0 applied steps.
- Check in the corrected pairs: on 789 / 787 / 2047 rows the host merged, the gate skipped and the replay stayed
  idle. On 52 / 54 / 162 rows the host refused, and the gate replayed on every one (44 / 44 / 141 acted). That
  is **0 violations** on all three models (c-logs/c2-pairs-all-composite.txt).

**(c) The different-element comparison left out "misplaced".** The frozen line reads "0 misplaced, no change
against ourHost", but different-vs-ourhost.py compared only the lost and clash sets. It now also compares
`placed=false`. Today's placement on a row ourHost refused (where the harness does not check placement) is
read from `pageLineMergeOnly`, which the proof shows ends where ourHost does on every pair. The composite's
misplaced rows are 0 / 2 / 23 (small / lanes / gateway). All of them are misplaced today too: the local move
is lost on a refusal. So **0 are new**, and on gateway 4 rows that are misplaced today are placed in the
composite. The first run gives the same counts (c-logs/pairs-all-different-v2.txt). The auditor's detail holds
too: of the 5 gateway move-vs-waypoint regressions, 3 are a mixed list (`waypoint[]=neither`) and only 2 let
the local route win over the peer's bend point. The breakdown below is corrected.

Every command runs from the worktree root, prefixed with
`export PATH="$HOME/.nvm/versions/node/v22.23.2/bin:$PATH"; unset -f node corepack npm npx yarn 2>/dev/null; hash -r;`.
Raw logs and outputs: spike-3037/c-logs/.

## What was built

| Change | Where |
|---|---|
| The page opens the base text through the host: a peer write of `opened`, imported by the kernel with the replay switched off (or, when the host already holds it, a direct import that empties the replay window). The host's revision text, its revision and the page's revision then agree | `PairPage.openThroughHost`, spec `crossingOnThePage` |
| `settle()`: waits until no message is on its way, the host merges nothing and the host holds the page's export, then 30 ms and once more (the kernel replays after `import.done`) | spec |
| The emulated host can run the core's own `CrossingEditMerge` (libs/modeler-core, the three attempts, the revision texts) with `BpmnCrossingEditRules` on `ModdleBpmnTextParser` (the product gate, async). Only the store and the document are stand-ins. While a core merge awaits its gate, later commands queue behind it (as `orderedDocumentDispatch`) and count as in flight | apps/bpmn-webview/src/testing/coreCrossingEditMerge.ts, emulatedExtensionHost.ts (`useCoreCrossingEditMerge`, `setCrossingEdits`), hostDocument.ts (`writeMergedAt`, `advanceRevision`, `recordRevisionText`, settable `crossingEdits`) |
| A spike-only kernel event `localEdit.replay`: a listener answering `false` discards the replay window for that import | packages/bpmn-modeler/src/kernel/service/localEditReplay.ts (`capture`) |
| Page strategies from one factory: `pageReplay` (drop host, replay at every import: Way 2 as planned), `pageReplayBehindLineMerge` (core merge host, verdict wait, replay only after a refusal: the composite) **(corrected)**, `pageReplayEveryImportBehindLineMerge` (the first, racing composite, kept for reference), `pageLineMergeOnly` (core merge host, verdict wait, replay off: the harness proof). `VITE_PEER_SIM_PAGE_STRATEGIES` filters them | spec `ALL_PAGE_STRATEGIES`, `replayOnRefusal` |
| The emulated host answers every page sync before it pushes a text, when asked (`answerSyncsBeforePushing`) | emulatedExtensionHost.ts, emulatedExtensionHost.spec.ts |
| Row note per pair: `replay=`, `host=` (outcome of every page sync of the pair, e.g. `dropped:sameLines,accepted`), undo probe, `loss=`, `hostDropped=`, and the harness flags `hostDiffers`, `openedDiffers`, `firstSyncAt=<sync>/<base>` (first sync not made at the opened revision), `baseWrong` (the host merged the first sync against a base other than `opened`) | spec |
| A page row is scored against the L text the page made (`PageResult.made`): an appended task gets ids of its own on the page | spec |
| Timed runs: `VITE_PEER_SIM_CORE_MERGE=1` has a merging host run the core merge too; `coreMerge` in each `PEER_SIM_RESULT` | spec |
| Pairs test timeout 1 h -> 4 h (the first gateway run with three page strategies timed out at 3600 s) | spec |

How the composite runs **(corrected)**: the page makes L and sends its sync, and the peer's P reaches the host.
The host holds its push of P until it has answered the crossed L sync with the core merge. If it merges, the page
gets the merged text, and the replay is switched off for that import (gate `skipped`). If it refuses, the page
gets P, and the replay applies L, or drops it with a `localEdit` loss. The replayed edit goes out as a sync at the
new revision, and the host accepts it. Replay outcomes on small (composite): rename applied 9 / dropped 4 / no
replay 103; move 6 / 4 / 106 (c-logs/c2-pairs-all-composite-replay.txt). In the first run, the 103 and 106 were
`alreadyThere`, and 9 replays acted on merged rows.

Not used: the emulator's stand-in gate `admitMergedBpmn` in the pairs' host (it still scores the rows' `gate=`
field, as before). The core merge's retry ("document changed during the gate") never fires in the pairs: nothing
writes during a gate.

## Step 1: the harness fix, proved

Command (functional, no lock), two processes in parallel; gateway split in two because one process with three page
strategies exceeded the old 1 h test timeout:

    VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' VITE_PEER_SIM_PAIR_MODELS=small,lanes \
      VITE_PEER_SIM_PAGE_STRATEGIES='^(pageReplay|pageReplayBehindLineMerge|pageLineMergeOnly)$' \
      corepack yarn vitest run --project bpmn-webview-browser --silent=false \
      apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > c-logs/pairs-small-lanes.log 2>&1
    # gateway: VITE_PEER_SIM_PAIR_MODELS=gateway with '^pageReplayBehindLineMerge$' > c-logs/pairs-gateway-composite.log
    #          and with '^(pageReplay|pageLineMergeOnly)$' > c-logs/pairs-gateway-replay-proof.log
    grep PEER_PAIRS_RESULT <logs> | sed 's/^.*PEER_PAIRS_RESULT /PEER_PAIRS_RESULT /' > c-logs/pairs-all.jsonl
    command python3 composite-q1.py c-logs/pairs-all.jsonl > c-logs/pairs-all-composite.txt

Durations: small+lanes 3364 s (page phases 1619 s, 1605 s); gateway composite 1556 s (page 1392 s); gateway
pageReplay+proof 2952 s. Load average 4-6 throughout (other sessions).

`pageLineMergeOnly` (replay off, core merge host) against `ourHost`, pair by pair, same `lost`, same `clash` and the
same refusal (ourHost `conflict` <=> the host dropped the page's sync):

| Model | Pairs | Same lost + clash + refusal | Refused (ourHost / page host) | `baseWrong` | `firstSyncAt` mismatch | `openedDiffers` |
|---|---|---|---|---|---|---|
| small | 841 | **841** | 52 / 52 | 0 | 0 | 0 |
| gateway | 2209 | **2209** | 162 / 162 | 0 | 0 | 0 |
| lanes | 841 | **841** | 54 / 54 | 0 | 0 | 0 |

Ids of appended elements are normalised (`(Flow|Activity)_xxxxxxx`); with raw ids 838 / 2204 / 836 match, the rest
differ only in those random ids. Q1 sets of `pageLineMergeOnly` equal ourHost's exactly on all three models
(c-logs/pairs-all-q1.txt). **The fix holds**: with the replay off, the page under the merging host ends where
ourHost does. The core gate admitted every text the line merge produced (0 refusals beyond the line merge's).

Two things this proof needed, found on a first small-only run (c-logs/proof-small.log, before d3414aa86):
- 84 append rows read as a lost local edit, because they were scored against the pairs' L text with other random
  ids. Fixed by scoring against the page's own L (`made`); after it, 841/841.
- `hostDiffers` 2 / 1 / 2 rows (documentation x extension on one task): the page's export orders the merged
  children differently from the host's merged text, so their bytes never agree. Same properties (they match
  ourHost); not a harness error.

A side effect to know when reading rows: the harness runs `misplacedElements` only on rows that return a text. A
page strategy returns P on a refusal, so its refusals are checked where ourHost's are not. That is why
`pageLineMergeOnly` shows "misplaced" 0 / 27 / 2 different-element rows with 0 regressions: the same refusals.

**Rerun with the verdict wait (corrected run)**: script spike-3037/c2-pairs-run.sh
(four processes: small, lanes, gateway composite, gateway proof; 15:29-15:55, 1567 s wall, load 3-5). The
`pageLineMergeOnly` proof still reads **841 / 2209 / 841** (refused 52 / 162 / 54, the same pairs as ourHost;
`baseWrong`, `firstSyncAt` and `openedDiffers` 0). `hostDiffers` is 2 / 1 / 2 as before, with the same cause.
`pageReplay` was not rerun: the change does not touch the drop host.

`pageReplay` (drop host) after the fix reproduces W2's numbers on all three models (D tasks 12/16, 13/18, 12/16;
D events 20/22, 38/42, 20/22; S 21/21, 35/35, 21/21; regressions 208 / 529 / 206), so opening through the host
changed nothing for it.

## Step 3: the pairs, Q1 against the frozen lines (baseline on current main)

**(corrected run)** `command python3 composite-q1.py c-logs/c2-pairs-all.jsonl` (c-logs/c2-pairs-all-composite.txt),
`command python3 pairs-q1.py c-logs/c2-pairs-all.jsonl ourHost,pageReplayBehindLineMerge,pageLineMergeOnly`
(c-logs/c2-pairs-all-q1.txt), `command python3 different-vs-ourhost.py c-logs/c2-pairs-all.jsonl`
(c-logs/c2-pairs-all-different.txt), `command python3 w2-replay-q1.py c-logs/c2-pairs-all.jsonl pageReplayBehindLineMerge`
(c-logs/c2-pairs-all-composite-replay.txt). Models small / gateway / lanes. ourHost and pageReplay columns
come from the first run (pairs-all.jsonl). ourHost is unchanged in the corrected run.

| Set (frozen go / no-go) | ourHost (today) | pageReplay (drop host) | **Composite** `pageReplayBehindLineMerge` | Composite vs line |
|---|---|---|---|---|
| D tasks (100 % / below 90 %) | 12/16, 14/18, 12/16 | 12/16, 13/18, 12/16 | **16/16, 18/18, 16/16 (100 %)** (unchanged by the correction) | **go** |
| D events, gateways, flows (at least 90 % / below 75 %) | 8/22, 7/42, 8/22 | 20/22, 38/42, 20/22 | **21/22, 38/42, 21/22 (95.5 / 90.5 / 95.5 %)** (unchanged) | **go** (gateway on the line) |
| S: peer wins, each told (100 % / any local win or mixed value) | 14/21, 26/35, 14/21; 7 / 9 / 7 mixed | 21/21, 35/35, 21/21 | **14/21, 26/35, 14/21; 7 / 9 / 7 mixed, none with a notice; 0 local wins** | **no-go** (expected) |
| Different elements (0 misplaced, no change against ourHost / any regression) | - | 208 / 529 / 206 | properties: **0 / 19 / 0 rows changed for the worse; 0 / 6 / 0 improved**. misplaced **(corrected)**: 0 / 23 / 2, of which **0 new**: every one is misplaced today too (ourHost refused); 0 / 4 / 0 fixed | **no-go on gateway** (the 19 rows) |

The Q1 numbers are the same as in the first run. The race only changed which notice a few rows got, not what
the document held.

Composite D split by what the host did with the crossed sync (`host` note):
- small and lanes: D tasks 12 merged by the line merge + 4 refused and carried by the replay; D events 8 merged +
  13 of 14 refused carried by the replay.
- gateway: D tasks 14 merged + 4 refused carried; D events 7 merged + 31 of 35 refused carried.
- Every D miss (1 / 4 / 1) is a local `documentation` edit against a peer rename (events, and the gateway on the
  gateway model): the line merge refuses (same start tag), and documentation is not replayable (window
  `notReplayable:element.updateProperties`). The loss has the host's drop notice.

S, as expected before #3147: the 7 / 9 / 7 mixed values are the line merge's, the same pairs as ourHost's:
- documentation/documentation 4 / 6 / 4: both documentations kept, **no notice**.
- waypoint/waypoint 3 / 3 / 3: both bend points in one list, **no notice (corrected)**. In the first run the
  racing replay dropped the page's route with a `localEdit` loss ("a peer changed that route") before the merged
  text arrived, so the page said the peer won although the document held the mix. With the replay gated, the
  host merges and nobody is told, as today.
- The other 14 / 26 / 14 S pairs: the line merge refuses, the replay drops with a page `localEdit` loss: peer wins,
  told (14/14, 26/26, 14/14). Flow label/label 3/3, 5/5, 3/3 the same way.

Different elements, against ourHost row by row (every different-element row, property sets, random ids
normalised, misplaced compared as described in "Audit corrections"):
- small 696/696 and lanes 696/696 with the same properties as today. Misplaced: small 0. Lanes 2, both append/append
  pairs (Task_Ship against StartEvent_Received and against Task_Check). ourHost refuses them too and loses the
  same local append, so they are not new.
- gateway properties: 1947 unchanged, 6 improved (ourHost refused, the composite keeps both), **19 changed for
  the worse**. All 19 are adjacent pairs that ourHost refused (the local edit lost with a notice). There, the
  composite's replay re-lays a shared flow or a label instead. **(corrected breakdown)**:
  - 6 move/move with both ends of a flow moved (`Flow_x.di.waypoint[]=neither`): no merge can keep either side's
    list. It is arguably a correct re-layout, but still a change.
  - 5 move against the peer's bend point on the flow the move re-lays: 3 a mixed list (`neither`), 2 the local
    route wins the clash.
  - 8 the peer loses a label position: a replayed move re-lays a flow whose label the peer moved (4). A replayed
    rename or jobPriority on Gateway_Approved re-positions its label after the peer moved an adjacent task (4).
  - In all 19, the only notice is the host's drop notice for the local edit, which is false because the replay
    kept it. The peer is told nothing. The first text said "13 the peer loses a value"; that counted the 3 mixed
    lists as peer losses.
- gateway misplaced: 23, all misplaced today too (ourHost refused, the local move or the moved flow end is lost).
  4 rows misplaced today are placed in the composite. pairs-q1.py prints "misplaced 23" for the composite and 0
  for ourHost, because it checks ourHost only on rows ourHost merged. `pageLineMergeOnly` prints 27 for the same
  reason.
- pairs-q1.py's "regressions vs ourHost" reads 0 here, because it only counts rows where ourHost lost nothing.
  different-vs-ourhost.py is the stricter comparison, and the numbers above come from it.

## Q3 (composite, every row is a full text)

| Check | small (841) | gateway (2209) | lanes (841) | ourHost (clean rows) |
|---|---|---|---|---|
| well-formed / drawn / new import warnings | 841 / 841 / 0 | 2209 / 2209 / 0 | 841 / 841 / 0 | same |
| edgesTouch=false | 5 | 7 | 5 | 5 / 7 / 5 |
| labelsNear=false | 0 | 2 | 0 | 0 / 2 / 0 |
| churn != 0 | 0 | 2 | 0 | 0 |
| gate (stand-in) != admitted | 0 | 0 | 0 | 0 |

The same in the corrected run (c-logs/c2-pairs-all-q1.txt). The broken edges and far labels come from the line
merge (#3148, move against append) and are identical to today. Read against the frozen line ("every edge and
label in place"), Q3 misses on them. The replay adds none.

## Hard gates (composite)

| Gate | small | gateway | lanes | Verdict |
|---|---|---|---|---|
| Silent local loss (a local property lost, no page loss and no host drop) | 0 | 0 | 0 | holds for local edits |
| Mixed value without a notice **(corrected)** | **25**: doc/doc 4 and waypoint/waypoint 3 (S), adjacent move/move 6, move/waypoint 6, waypoint/move 6 | **23**: doc/doc 6, waypoint/waypoint 3, move/move 4, move/waypoint 5, waypoint/move 5 | **25** (as small) | **fails**. These are exactly the rows `pageLineMergeOnly` (today) mixes without a notice, all from the line merge (#3147 and the adjacent waypoint mixes) |
| Mixed value with a misleading notice **(corrected)** | **0** (first run: 9, an artefact of the racing replay) | **9**: the replay's own move/move 6 and move/waypoint 3 above, with only the host's false drop notice | **0** | counted apart |
| Peer value lost, told to nobody | 2 (rename and jobPriority against a labelMove on EndEvent: the replay's updateLabel re-positions the peer's moved label) | 14 (8 different-element label rows above + 6 same-element label rows) + 2 clashes the local side wins | 2 | **fails** (Way 2's known peer-layout loss, follow-up 10 of the results block) |
| Reverted peers (undo probe on every pair with an applied replay and a non-empty stack) | 0 of 25 (all `undo=peer`) | 0 of 84 (71 `peer`, 13 `peerKept`) | 0 of 25 | holds |
| False host drop notice (D pair kept, but the host announced a drop of the crossed sync) | 17 (D events 13, D tasks 4) | 35 (31, 4) | 17 (13, 4) | wrong notice (follow-up 9 of the results block) |
| Harness flags `baseWrong` / `firstSyncAt` / `openedDiffers` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | |

Undo probe numbers: c-logs/c2-pairs-all-composite-replay.txt ("undo probe") and the gates line of
c2-pairs-all-composite.txt. The replay runs only after a refusal, so the probe covers only refused pairs, the
same 25 / 84 / 25 as in the first run. 0 pairs ended `undo=stackEmpty` with an applied step.

## Verdict of the composite against the frozen lines (baseline, before #3147 and #3148)

The verdict is unchanged by the correction. The reasons are corrected where marked.

- Q1 D tasks: **go** (100 % on all three).
- Q1 D events, gateways, flows: **go** (95.5 / 90.5 / 95.5 %; gateway sits on the 90 % line).
- Q1 S: **no-go**: 7 / 9 / 7 mixed values from the line merge in front, none with a notice **(corrected: the
  first run's "peer won" notice on waypoint/waypoint came from the racing replay)**, as expected before #3147.
- Q1 different elements: **no-go on gateway**. 19 rows changed for the worse: 9 mixed lists, 2 local wins and
  8 peer label losses **(corrected breakdown)**, none told to the peer. Misplaced: 0 new on all three
  **(corrected: now compared)**. No change on small and lanes.
- Q3: no new warning; broken edges and far labels equal today's (#3148).
- Hard gates: silent loss **fails**. The line merge's mixed values are the same rows as today, and the replay
  overwrites peer layout on gateway. Reverted peers **holds**.
- Q2 re-crossings per replayed edit (timed, 500): **not measured (corrected)**. With the replay gated on a
  refusal, the host refused no sync at 500 in 10 seeds, so no replay ran. The first run's "0 of 19, go" counted
  racing replays and is withdrawn. Longest task per crossing at 500: 108-119 ms (import only).

What would close the gaps (none built or measured here): #3147 for S and the adjacent waypoint mixes; #3148 for the
broken edges; follow-up 10 (replay a rename without moving the peer's label, judge label moves relative to their
owner) plus not re-laying a flow whose waypoints the peer changed, for the 19 gateway rows and 2 / 6 / 2
same-element label rows; follow-ups 8 and 9 for the false notices; and **(new)** a verdict per page sync that
the page waits for before it imports (the composite needs it to replay only on refusal; no host sends it).

## Q2: timed runs of the composite (n4-P3s, small and 500, seeds 0-9, 60 s, rename only)

### Corrected run: verdict wait, replay only on refusal **(corrected)**

Under the soak lock (taken 15:55:23, load 5.05 / 3.57 / 3.10; released 16:16:38, load 2.52 / 3.01 / 2.92). Script
spike-3037/c2-timed-run.sh; it runs:

    VITE_PEER_SIM=1 VITE_PEER_SIM_CORE_MERGE=1 VITE_PEER_SIM_REPLAY_ON_REFUSAL=1 \
      VITE_PEER_SIM_ONLY='^(small|medium500)-n4-P3s-ours$' VITE_PEER_SIM_SEEDS=0,1,2,3,4,5,6,7,8,9 \
      corepack yarn vitest run --project bpmn-webview-browser --silent=false \
      apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > c-logs/timed-composite-onrefusal.log 2>&1
    command python3 w2-timed-summary.py c-logs/timed-composite-onrefusal.log > c-logs/timed-composite-onrefusal-summary.txt

`20 passed | 4 skipped`, 1275 s. `coreMerge=True` and `onRefusal True` in every result.

| Run | local made / lost / silent | peer lost | crossings | syncs the host refused | gate: imports replayed / skipped | replay steps applied / alreadyThere / dropped | replayed edits / re-crossings | wrong notices (host, page) | accept latency p50 median / p90 median / max (ms) | longest task per crossing, per-seed max (ms) |
|---|---|---|---|---|---|---|---|---|---|---|
| composite, small | 205 / 5 / 0 | 0 | 10 | 5 (seeds 3, 6 x2, 7, 9) | 5 / 557 | 0 / 1 / 2 | **0 / 0** | 5 (0, 5) | 24 / 28 / 42 | no task of 50 ms or more |
| composite, 500 | 205 / 0 / 0 | 0 | 12 | **0** | 0 / 545 | 0 / 0 / 0 | **0 / 0** | 0 | 47 / 68 / 180 | 108-119 |

- **Re-crossings per replayed edit at 500: not measurable.** The host refused no sync in 10 seeds, so the
  replay never ran. "0.000" in the summary is the script's guard against dividing by 0, not a rate. Against the
  frozen line (at most 0.1 / above 0.3), the composite's re-crossing rate is **not measured**. The first run's
  "0 of 19, go" is withdrawn. On small, too, no replayed edit applied, so there is no rate either.
- All 5 refusals on small are renames of a task or event the peer renamed in the same second (`sameLines`). Of
  the 5 gated replays, 2 dropped the step (a page `localEdit` loss), 1 found it `alreadyThere`, and 2 had an
  empty window. The window was empty because an earlier import, whose text left the host before the page sent
  that sync, was skipped by the gate and discarded the window. Seed 6's "sync sent while the peer text waited
  for its import" is this case. All 5 losses are visible (host drop notice), 0 silent, 0 peer lost, 0 misplaced.
  This is a hole in the gate: it can only decide on verdicts the page already has when an import starts.
- The 5 wrong page notices (seed 6) are W2's known cause (follow-up 8): one dropped step's notice names markers
  of earlier renames the host had already accepted. The first run had 137; most of them came from replays the
  gate now skips.
- Accept latency is the same as in the first run (it measures the page's own syncs). What the verdict wait costs
  the peer's text (the push is held until the page's syncs are answered) was **not measured**: the timed runs
  record receipt-to-import on the page, which starts after the hold.
- Longest task per crossing at 500: 108-119 ms, now import only (no replay ran). The frozen 150 ms line belongs
  to the block bench (import + replay + export), which was not rerun.

### First run (replay at every import, racing the merge): kept for the record, not a measurement of the composite

Under the soak lock (taken 14:56:25, load 3.67 / 4.27 / 4.65; released 15:17:41, load 3.10 / 2.82 / 3.15). Script
spike-3037/c-timed-run.sh; it runs:

    VITE_PEER_SIM=1 VITE_PEER_SIM_CORE_MERGE=1 VITE_PEER_SIM_ONLY='^(small|medium500)-n4-P3s-ours$' \
      VITE_PEER_SIM_SEEDS=0,1,2,3,4,5,6,7,8,9 corepack yarn vitest run --project bpmn-webview-browser --silent=false \
      apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > c-logs/timed-composite.log 2>&1
    command python3 w2-timed-summary.py c-logs/timed-composite.log > c-logs/timed-composite-summary.txt

`20 passed | 4 skipped`, 1276 s. Merging host with the core's `CrossingEditMerge` and gate (`coreMerge=True` in
every result), kernel replay on. W2's merge-host row (the emulator's stand-in gate) beside it for comparison.

| Run | local made / lost / silent | peer lost | crossings | replay steps applied / alreadyThere / dropped | replayed edits / re-crossings (per replayed edit) | wrong notices (host, page) | accept latency p50 median / p90 median / max (ms) | longest task per crossing, per-seed max (ms) |
|---|---|---|---|---|---|---|---|---|
| composite, small | 205 / 5 / 0 | 0 | 11 | 7 / 129 / 72 | 7 / 0 (**0.000**) | 137 (0, 137) | 24 / 26 / 45 | no task of 50 ms or more |
| composite, 500 | 205 / 0 / 0 | 0 | 17 | 19 / 200 / 1 | 19 / 0 (**0.000**) | 1 (0, 1) | 48 / 68 / 196 | 118-154 |
| W2 merge host (stand-in gate), small | 205 / 5 / 0 | 0 | 9 | 5 / 129 / 72 | 5 / 0 | 137 (0, 137) | 24 / 27 / 40 | none |
| W2 merge host (stand-in gate), 500 | 205 / 0 / 0 | 0 | 19 | 22 / 200 / 1 | 22 / 0 | 1 (0, 1) | 46 / 62 / 221 | 118-154 |

- Lost on small, all visible: "sync dropped by the host" 4, "sync sent while the peer text waited for its import,
  dropped by the host" 1. 0 silent, 0 peer lost, 0 misplaced in all 20 runs.
- ~~Re-crossings per replayed edit at 500: 0 of 19, **go**~~ **(withdrawn)**: the host dropped 0 syncs at 500
  (`dropReasons {}` in all 10 seeds), so none of the 19 replays followed a refusal. They raced merges the host
  had already made: 17 syncs came back `alreadyMerged` (19 applied steps). On small, seeds 0, 1 and 5 each applied a step with
  no dropped sync.
- The 137 wrong page notices on small are W2's known cause: the window holds renames the host already accepted, so
  a peer's later rename of the same task drops the step with "a peer changed that label" although our marker is in
  the label (follow-up 8, "applied through"). The core gate changes nothing there.
- Longest task per crossing at 500: 118-154 ms, one seed over 150 ms. This carries the import's draw; the frozen
  150 ms line belongs to the block bench (import + replay + export), which was not rerun: the page's work is the
  same in the composite, the kernel change is one event fire per capture.
- The timed runs only rename, so they measure cost and feedback, not Q1.

## Not run or not checked

- Whether VS Code's real timing folds P and the merged push the way the emulator did in the first run. Not
  checked. The corrected composite does not depend on it, because the page waits for the verdict. But that wait
  is a protocol addition (a verdict per page sync) that no host has, and it was not built in the product.
- The cost of the verdict wait on a real host (the page imports later by one round trip plus the merge time).
  Only the emulator's timed runs below measure it.
- The pairs with the emulator's stand-in gate in the composite (only the core gate was run).
- The core merge's retry path under concurrent writes (cannot happen in the pairs).
- Timed runs at 2000 nodes; timed runs for moves, properties, resizes and waypoints (the timed runs rename only).
- The block bench (Q2 longest task, replay alone) on this branch: not rerun.
- The composite timed runs with the emulator's stand-in gate (W2's merge-host runs are the nearest comparison).
- `pageReplay` and the racing `pageReplayEveryImportBehindLineMerge` were not rerun after 833b00dd2. The
  change does not touch the drop host, and the racing composite's numbers are the first run's.
- The full `bpmn-webview` and `bpmn-modeler` coverage gates, repo lint, knip, fitness. Run after 833b00dd2:
  `tsc --noEmit -p apps/bpmn-webview/tsconfig.spec.json` (0 errors), eslint on the three changed files
  (clean), `vitest run --project bpmn-webview apps/bpmn-webview/src/testing/` (13 files, 121 tests green,
  including 2 new specs for the verdict wait).
- Whether the existing bpmn-webview browser specs that drive the emulated host still pass with the queued
  command handling and the verdict wait (only `apps/bpmn-webview/src/testing/` ran). Both are off unless a
  strategy or the env sets them.

## How to rerun after main moves (for example after #3147 and #3148)

    WT=<checkout of spike-3037/way2-composite>
    S=spike-3037
    export PATH="$HOME/.nvm/versions/node/v22.23.2/bin:$PATH"; unset -f node corepack npm npx yarn 2>/dev/null; hash -r
    # 1. merge the newer main (signed); resolve conflicts in the spike files only
    #    (peerChangeCrossingSim.browser.spec.ts, emulatedExtensionHost.ts, hostDocument.ts, coreCrossingEditMerge.ts,
    #    localEditReplay.ts); coreCrossingEditMerge.ts imports libs/modeler-core by relative path: re-check those paths
    git -C $WT fetch -q origin
    git -C $WT merge -S --no-ff origin/main -m "chore: merge origin/main into the way 2 composite branch" \
      -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
    cd $WT && corepack yarn install
    # 2. checks
    node_modules/.bin/tsc --noEmit -p apps/bpmn-webview/tsconfig.spec.json
    corepack yarn vitest run --project bpmn-webview apps/bpmn-webview/src/testing/
    corepack yarn test packages/bpmn-modeler/src/kernel/domain/localEditStep.spec.ts packages/bpmn-modeler/src/kernel/domain/localEditHistory.spec.ts packages/bpmn-modeler/src/kernel/domain/lostEdit.spec.ts packages/bpmn-modeler/src/kernel/service/localEditReplay.browser.spec.ts
    # 3. pairs: the composite (replay on refusal) and its proof (replay off), four processes, no lock, about 30 min wall
    #    -> c-logs/c2-pairs-{small,lanes,gateway-composite,gateway-proof}.log and c-logs/c2-pairs-all.jsonl
    #    (edit the c2- prefix in the script to keep earlier logs)
    $S/c2-pairs-run.sh > $S/c-logs/c2-pairs-driver.log 2>&1
    # 4. analyse. First the proof: "proof pageLineMergeOnly vs ourHost" must read 841 / 2209 / 841, and the
    #    "replay-on-refusal check" must show 0 violations, before the composite's numbers count
    J=$S/c-logs/c2-pairs-all.jsonl
    command python3 $S/composite-q1.py $J > $S/c-logs/c2-pairs-all-composite.txt
    command python3 $S/pairs-q1.py $J ourHost,pageReplayBehindLineMerge,pageLineMergeOnly > $S/c-logs/c2-pairs-all-q1.txt
    command python3 $S/different-vs-ourhost.py $J > $S/c-logs/c2-pairs-all-different.txt
    command python3 $S/w2-replay-q1.py $J pageReplayBehindLineMerge > $S/c-logs/c2-pairs-all-composite-replay.txt
    # 5. timed runs of the composite (plan section 5 Q2): core merge, verdict wait, replay on refusal, under the
    #    soak lock (the script takes it and releases it on exit, also on failure)
    $S/c2-timed-run.sh -after-main    # -> c-logs/timed-composite-onrefusal-after-main.log and -summary.txt

The timed runs support renames only (spec, timed block), so no other edit kind can be timed without extending it.
In the timed summary, check `onRefusal True` in every seed, and that `gate replay` is not above `syncs dropped`.
