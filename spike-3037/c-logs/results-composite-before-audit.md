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
| Page strategies from one factory: `pageReplay` (drop host, replay on: Way 2 as planned), `pageReplayBehindLineMerge` (core merge host, replay on: the composite), `pageLineMergeOnly` (core merge host, replay off: the harness proof). `VITE_PEER_SIM_PAGE_STRATEGIES` filters them | spec `ALL_PAGE_STRATEGIES` |
| Row note per pair: `replay=`, `host=` (outcome of every page sync of the pair, e.g. `dropped:sameLines,accepted`), undo probe, `loss=`, `hostDropped=`, and the harness flags `hostDiffers`, `openedDiffers`, `firstSyncAt=<sync>/<base>` (first sync not made at the opened revision), `baseWrong` (the host merged the first sync against a base other than `opened`) | spec |
| A page row is scored against the L text the page made (`PageResult.made`): an appended task gets ids of its own on the page | spec |
| Timed runs: `VITE_PEER_SIM_CORE_MERGE=1` has a merging host run the core merge too; `coreMerge` in each `PEER_SIM_RESULT` | spec |
| Pairs test timeout 1 h -> 4 h (the first gateway run with three page strategies timed out at 3600 s) | spec |

How the composite runs (VS Code's order, not a sequential "merge first, then decide"): the page makes L and
sends its sync; the peer's P reaches the host, which pushes P; the crossed L sync reaches the host, which runs
the core merge. If it merges, it pushes the merged text. The page's import throttle mostly folds P and the merged
push, so the page imports the merged text and the replay finds its steps `alreadyThere`. If it refuses, the page
imports P and the replay applies L (or drops it with a `localEdit` loss); the replayed edit goes out as a sync at
the new revision, which the host accepts. Replay outcomes on small (composite): rename applied 9 / alreadyThere 103
/ dropped 4; move 6 / 106 / 4 (c-logs/pairs-all-composite-replay.txt).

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

`pageReplay` (drop host) after the fix reproduces W2's numbers on all three models (D tasks 12/16, 13/18, 12/16;
D events 20/22, 38/42, 20/22; S 21/21, 35/35, 21/21; regressions 208 / 529 / 206), so opening through the host
changed nothing for it.

## Step 3: the pairs, Q1 against the frozen lines (baseline on current main)

`command python3 pairs-q1.py c-logs/pairs-all.jsonl ourHost,pageReplay,pageReplayBehindLineMerge,pageLineMergeOnly`
(c-logs/pairs-all-q1.txt) and `command python3 composite-q1.py c-logs/pairs-all.jsonl`
(c-logs/pairs-all-composite.txt). Models small / gateway / lanes.

| Set (frozen go / no-go) | ourHost (today) | pageReplay (drop host) | **Composite** `pageReplayBehindLineMerge` | Composite vs line |
|---|---|---|---|---|
| D tasks (100 % / below 90 %) | 12/16, 14/18, 12/16 | 12/16, 13/18, 12/16 | **16/16, 18/18, 16/16 (100 %)** | **go** |
| D events, gateways, flows (at least 90 % / below 75 %) | 8/22, 7/42, 8/22 | 20/22, 38/42, 20/22 | **21/22, 38/42, 21/22 (95.5 / 90.5 / 95.5 %)** | **go** (gateway on the line) |
| S: peer wins, each told (100 % / any local win or mixed value) | 14/21, 26/35, 14/21; 7 / 9 / 7 mixed | 21/21, 35/35, 21/21 | **14/21, 26/35, 14/21; 7 / 9 / 7 mixed; 0 local wins** | **no-go** (expected) |
| Different elements (no change against ourHost / any regression) | - | 208 / 529 / 206 | **0 / 19 / 0 rows changed for the worse; 0 / 6 / 0 improved** | **no-go on gateway** |

Composite D split by what the host did with the crossed sync (`host` note):
- small and lanes: D tasks 12 merged by the line merge + 4 refused and carried by the replay; D events 8 merged +
  13 of 14 refused carried by the replay.
- gateway: D tasks 14 merged + 4 refused carried; D events 7 merged + 31 of 35 refused carried.
- Every D miss (1 / 4 / 1) is a local `documentation` edit against a peer rename (events, and the gateway on the
  gateway model): the line merge refuses (same start tag), and documentation is not replayable (window
  `notReplayable:element.updateProperties`). The loss has the host's drop notice.

S, as expected before #3147: the 7 / 9 / 7 mixed values are the line merge's, the same pairs as ourHost's:
- documentation/documentation 4 / 6 / 4: both documentations kept, **no notice**.
- waypoint/waypoint 3 / 3 / 3: both bend points in one list. The page's replay drops its route with a `localEdit`
  loss ("a peer changed that route") on P, then the merged text arrives with the mix. So there is a notice, but it
  says the peer won, which is not what the document holds.
- The other 14 / 26 / 14 S pairs: the line merge refuses, the replay drops with a page `localEdit` loss: peer wins,
  told (14/14, 26/26, 14/14). Flow label/label 3/3, 5/5, 3/3 the same way.

Different elements (`command python3 different-vs-ourhost.py c-logs/pairs-all.jsonl`, c-logs/pairs-all-different.txt;
every different-element row against ourHost, with property sets, random ids normalised):
- small 696/696 and lanes 696/696 unchanged.
- gateway: 1947 unchanged, 6 improved (ourHost refused, the composite keeps both), **19 changed for the worse**, all
  adjacent pairs ourHost refused (the local edit lost with a notice), where the composite's replay instead re-lays
  a shared flow or label:
  - 6 move/move with both ends of a flow moved (`Flow_x.di.waypoint[]=neither`): no merge can keep either side's
    list; arguably a correct re-layout, still a change.
  - 13 the peer loses a value, told to nobody: a replayed move overwrites the peer's bend point on the flow it moves
    (5, two of them as a local win of the clash), a replayed move re-lays a flow whose label the peer moved (4), a
    replayed rename or jobPriority on Gateway_Approved re-positions its label after the peer moved an adjacent task
    (4).
  - pairs-q1.py's "regressions vs ourHost" reads 0 here, because it only counts rows where ourHost lost nothing.
    This file's comparison is the stricter one and is the number above.

## Q3 (composite, every row is a full text)

| Check | small (841) | gateway (2209) | lanes (841) | ourHost (clean rows) |
|---|---|---|---|---|
| well-formed / drawn / new import warnings | 841 / 841 / 0 | 2209 / 2209 / 0 | 841 / 841 / 0 | same |
| edgesTouch=false | 5 | 7 | 5 | 5 / 7 / 5 |
| labelsNear=false | 0 | 2 | 0 | 0 / 2 / 0 |
| churn != 0 | 0 | 2 | 0 | 0 |
| gate (stand-in) != admitted | 0 | 0 | 0 | 0 |

The broken edges and far labels are the line merge's (#3148, move against append), identical to today. Read
against the frozen line ("every edge and label in place"), Q3 misses on them; the replay adds none.

## Hard gates (composite)

| Gate | small | gateway | lanes | Verdict |
|---|---|---|---|---|
| Silent local loss (a local property lost, no page loss and no host drop) | 0 | 0 | 0 | holds for local edits |
| Mixed value without a notice | 16: doc/doc 4 (S), adjacent move/move 6, adjacent move/waypoint 6 | 15: doc/doc 6 (S), adjacent move/move 4, move/waypoint 5 | 16 (as small) | **fails**: all from the line merge (#3147 and the adjacent waypoint mix), the same rows today |
| Mixed value with a misleading notice | 9 (waypoint/move 6, waypoint/waypoint 3: the page says the peer won) | 17 | 9 | (counted apart) |
| Peer value lost, told to nobody | 2 (rename and jobPriority/labelMove on EndEvent: the replay's updateLabel re-positions the peer's moved label) | 14 (+2 clashes the local side wins), the 13 different-element rows above plus 4 same-element label rows | 2 | **fails** (Way 2's known peer-layout loss, follow-up 10 of the results block) |
| Reverted peers (undo probe on every pair with an applied replay and a non-empty stack) | 0 of 25 (all `undo=peer`) | 0 of 84 (71 `peer`, 13 `peerKept`) | 0 of 25 | holds |
| False host drop notice (D pair kept, but the host announced a drop of the crossed sync) | 17 (D events 13, D tasks 4) | 35 (31, 4) | 17 (13, 4) | wrong notice (follow-up 9 of the results block) |
| Harness flags `baseWrong` / `firstSyncAt` / `openedDiffers` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | |

Undo probe numbers: c-logs/pairs-all-composite-replay.txt ("undo probe"). Fewer probes than under the drop host,
because where the line merge merges, the page imports the merged text and the replay finds `alreadyThere` (not
undoable, stack empty); 0 pairs ended `undo=stackEmpty` with an applied step.

## Verdict of the composite against the frozen lines (baseline, before #3147 and #3148)

- Q1 D tasks: **go** (100 % on all three).
- Q1 D events, gateways, flows: **go** (95.5 / 90.5 / 95.5 %; gateway sits on the 90 % line).
- Q1 S: **no-go**, 7 / 9 / 7 mixed values from the line merge in front, as expected before #3147.
- Q1 different elements: **no-go on gateway** (19 rows changed for the worse, 13 of them a silent peer layout loss),
  no change on small and lanes.
- Q3: no new warning; broken edges and far labels equal today's (#3148).
- Hard gates: silent loss **fails** (line merge mixed values; peer layout overwritten by the replay); reverted
  peers holds.

What would close the gaps (none built or measured here): #3147 for S and the adjacent waypoint mixes; #3148 for the
broken edges; follow-up 10 (replay a rename without moving the peer's label, judge label moves relative to their
owner) plus not re-laying a flow whose waypoints the peer changed, for the 13 + 4 peer layout losses; follow-ups 8
and 9 for the false notices.

## Q2: timed runs of the composite (n4-P3s, small and 500, seeds 0-9, 60 s, rename only)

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
- Re-crossings per replayed edit at 500: 0 of 19, **go** against the frozen line (at most 0.1). The sample is
  small (19 edits).
- The 137 wrong page notices on small are W2's known cause: the window holds renames the host already accepted, so
  a peer's later rename of the same task drops the step with "a peer changed that label" although our marker is in
  the label (follow-up 8, "applied through"). The core gate changes nothing there.
- Longest task per crossing at 500: 118-154 ms, one seed over 150 ms. This carries the import's draw; the frozen
  150 ms line belongs to the block bench (import + replay + export), which was not rerun: the page's work is the
  same in the composite, the kernel change is one event fire per capture.
- The timed runs only rename, so they measure cost and feedback, not Q1.

## Not run or not checked

- The pairs with the emulator's stand-in gate in the composite (only the core gate was run).
- The core merge's retry path under concurrent writes (cannot happen in the pairs).
- Timed runs at 2000 nodes; timed runs for moves, properties, resizes and waypoints (the timed runs rename only).
- The block bench (Q2 longest task, replay alone) on this branch: not rerun.
- The composite timed runs with the emulator's stand-in gate (W2's merge-host runs are the nearest comparison).
- The full `bpmn-webview` and `bpmn-modeler` coverage gates, repo lint, knip, fitness. Run: harness unit specs,
  replay specs, `tsc --noEmit -p apps/bpmn-webview/tsconfig.spec.json`, eslint on the changed files.
- Whether the existing bpmn-webview browser specs that drive the emulated host still pass with the queued
  command handling (only `apps/bpmn-webview/src/testing/` ran; the queue is off unless a core merge is set).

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
    # 3. pairs (functional, no lock; about 1 h wall with the three processes in parallel)
    run() { env VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' VITE_PEER_SIM_PAIR_MODELS=$1 VITE_PEER_SIM_PAGE_STRATEGIES=$2 \
      corepack yarn vitest run --project bpmn-webview-browser --silent=false \
      apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts > $S/c-logs/$3.log 2>&1; }
    run small,lanes '^(pageReplay|pageReplayBehindLineMerge|pageLineMergeOnly)$' pairs-small-lanes &
    run gateway '^pageReplayBehindLineMerge$' pairs-gateway-composite &
    run gateway '^(pageReplay|pageLineMergeOnly)$' pairs-gateway-replay-proof &
    wait
    cat $S/c-logs/pairs-small-lanes.log $S/c-logs/pairs-gateway-composite.log $S/c-logs/pairs-gateway-replay-proof.log \
      | grep PEER_PAIRS_RESULT | sed 's/^.*PEER_PAIRS_RESULT /PEER_PAIRS_RESULT /' > $S/c-logs/pairs-all.jsonl
    # 4. analyse: proof (pageLineMergeOnly = ourHost per pair), Q1 sets, Q3, gates, different elements, replay/undo
    command python3 $S/composite-q1.py $S/c-logs/pairs-all.jsonl > $S/c-logs/pairs-all-composite.txt
    command python3 $S/pairs-q1.py $S/c-logs/pairs-all.jsonl ourHost,pageReplay,pageReplayBehindLineMerge,pageLineMergeOnly > $S/c-logs/pairs-all-q1.txt
    command python3 $S/different-vs-ourhost.py $S/c-logs/pairs-all.jsonl > $S/c-logs/pairs-all-different.txt
    command python3 $S/w2-replay-q1.py $S/c-logs/pairs-all.jsonl pageReplayBehindLineMerge > $S/c-logs/pairs-all-composite-replay.txt
    # 5. timed runs of the composite (plan section 5 Q2), under the soak lock (the script takes and releases it)
    $S/c-timed-run.sh -after-main     # -> c-logs/timed-composite-after-main.log and -summary.txt

The timed runs support renames only (spec, timed block), so no other edit kind can be timed without extending it.
The proof must still read 841 / 2209 / 841 before the composite's numbers count.
