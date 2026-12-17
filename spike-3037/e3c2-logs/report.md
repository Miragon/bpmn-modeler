# E3c fix of #3037: refuse a dropped bend, derive each route once

Branch `spike-3037/e3c-derived-route`, from 1a5600cf (the first E3c run). Three commits, pushed:

- 69ba892d `feat(shared): refuse a derived route that drops a bend point`: change 1 (decision 3) and change 3 (decision 2, names only).
- c2275189 `refactor(shared): derive each crossed route once per merge`: change 2.
- 6c52ef98 `chore(spike-3037): count an oracle-identical derived route apart in the pairs`: change 4 (decision 1) in the harness, plus a merged-text hash in the oracle log.
- The head with the logs is given at the end of this report.

## Short answer to the cost question

Yes, one pass is enough. The merge now reads base, ours and theirs once each and derives each route once. The gate no longer derives anything. At 2000 nodes a merge that derives a route now costs +23 to +36 ms over today's merge, down from +82 to +95 ms on the old head. That is about the cost of one derivation (32 to 34 ms). Clean merges cost the same as before.

## Changes

1. **Decision 3, dropped bend** (`crossingFlowRoutes.ts`, `dropsABend`). The rule applies to move × bend and bend × move: one side moved no end of the flow, so its changed route is a bend. A bend point is an inner waypoint of the bend side's route that has no base waypoint within ±1 px. If any bend point has no point of the derived route within ±1 px, the route is not derivable. The flow then goes to `routesNotDerived`, and the merge is refused with the existing notice. Move × move is not affected. The new specs were written first and failed first:
   - the lanes pair `move Task_Check x waypoint Flow_2`, rebuilt from the fixture's geometry;
   - fuzz seed 3037 case 31 (`straight IntermediateThrowEvent->Task`, move -104,80 × bend 0+59), in both directions (move × bend and bend × move);
   - a case where the route keeps its bend.
2. **Derive once** (`crossingFlowRoutes.ts`, `crossingEdit.ts`, both gates, the port).
   - `crossingRouteSides(sides)` reads each side once (`routeDrawing`), behind the existing route-line pre-check. It plans the routes and writes each derived route into all three sides at the positions that reading found. The line merge therefore sees the route as no side's change.
   - `mergeCrossingEdit` merges those sides and patches theirs. It returns `{ kind: "merged", text, routesNotDerived }`, which names the flows it could not derive.
   - The port changes from `CrossingEditDocumentRules.admitMerged(merged: string, sides)` to `admitMerged(merge: MergedCrossingEdit, sides)`.
   - The core gate (`BpmnCrossingEditRules`) and the emulator gate (`admitMergedBpmn`) refuse on `merge.routesNotDerived.length > 0`. The check sits where `routesNotDerived(merged, sides)` stood: after engine, sameProperty and detached, before the parse. This keeps every refusal and its notice kind exactly as before. The merge itself does not refuse, because that would put the route check ahead of `sameLines` and `sameProperty` and change notices.
   - Removed: `routesNotDerived(merged, sides)`, `flowRoutesIn`, the exported `withFlowRoutes`, and the gates' `options` parameter. The text no longer needs a re-read, because the derived route is written into every side before the merge.
   - Side effect: the old `mergeCrossingEdit` called `flowRoutesIn(theirs, …)` on every merge, with or without `deriveRoutes`. That was a full tag scan of theirs even on a clean merge. It is gone.
3. **Decision 2, oracle order: no behaviour change.**
   - Spec names now carry the order: `move × move, peer first: …`, `move × bend, bend side first: …`, `bend × move, bend side first: …`.
   - The `crossingFlowRoutes` doc comment says: move × move plays the peer first; move × bend and bend × move play the bend side first, and the moved end is re-laid.
   - The oracle spec header names decision 2, confirmed 2026-12-17. `peerFirst` is kept as a reference only.
4. **Decision 1, "derived" in the pairs harness** (`peerChangeCrossingSim.browser.spec.ts`).
   - Before the page is disposed, the harness plays every pair of moves, or move and bend, on the ends of one flow in one bpmn-js. It uses the harness's own `makeEdit`, with local-edit replay off: move × move peer first, a bend against a move bend side first. The resulting route of each shared flow is the oracle.
   - A misplaced id counts as derived only if it is that flow's DI and the merged route equals the oracle (±1 px). Such a row gets `placed=derived` and `derived=…` and is tallied as `derived`. Any other misplaced id still counts as misplaced.
   - `pairs-q1.py` prints the `derived` count.

## Frozen E3c lines (#3037, comment of 2026-12-16), new head

| Line | Go / no-go | Measured (new head 6c52ef98) | Met |
|---|---|---|---|
| Identical to the oracle (±1 px per waypoint, same count), the rest refused with a notice | go >= 95 % | Frozen population (the 18/14/18 E0 rows plus fuzz 360): **397/410 = 96.8 %**, 13 refused, 0 differ. E0 rows 49/50 (lanes: 1 refused); fuzz 348/360 (12 refused). Fresh seeds 1/42/9001: 967, 968 and 968 of 1000 (96.7 / 96.8 / 96.8 %), the rest refused, 0 differ. All 426 targeted cases, today's 13 gateway sameLines refusals included: 400/426 = 93.9 % (13 sameLines + 13 bend refusals), 0 differ | met |
| No-go: a derived route that does not dock, or differs from the oracle without a refusal | any | 0 of 3426 (426 + 3 × 1000) | not hit |
| Silent route mixes | 0 | 0. `e3c-pairs.py`: merged derived rows with a mixed or misplaced value not explained by an identical oracle route: 0/0/0. The one silent bend loss in the pairs (lanes, `move Task_Check x waypoint Flow_2`, route = ours) is now refused | met |
| Different elements: no row worse than E0 | no row worse | Kept 678/1920/676 (E0 678/1920/676). Refused 0/35/3 (E0 0/38/2). Lost 0. Misplaced 0/0/0 (E0 0/0/0); derived 18/17/15 (decision 1; first run: misplaced 18/17/15). Derived-route rows 18/17/17, all oracle-identical. Opens: as E0 (see the next rows). **Lanes: 1 row is worse by the letter**: `move Task_Check x waypoint Flow_2` was a silent route mix in E0 (counted under neither kept nor refused). It is now refused with a notice, as decision 3 requires. `pairs-q1.py` reads it as 1 regression against ourHost (the local move is dropped with a notice) | not met as written (1 row, by decision 3); met if a refusal with a notice is not worse than a silent mix. Owner to read |
| Both kept: tasks (reference) | | 12/16, 14/18, 12/16, unchanged | as E0 |
| Both kept: events, gateways, flows (reference) | | 8/22, 7/42, 8/22, unchanged | as E0 |
| Same property | peer wins with a notice, every time | 21/21, 35/35, 21/21 refused, peer wins, 0 local, 0 mixed; label/label 3/5/3 | met |
| Every result opens | no new warning, edges and labels in place | Clean rows 777/2034/774: wf 0, not drawn 0, warnings 0, broken edges 0, far labels 0/2/0 (the same 2 as E0, #3161), churn 0 | met |

Page strategy `pageDerivedRoute`, for reference: misplaced 0/3/25 plus derived 18/15/17. The 3 and 25 are the page's own refusal rows (the page shows the peer's text), as in the first run (0/2/25), plus the new lanes refusal. The gate refused 14/17/45 on the page (first run 14/16/45).

## Refusals the bend rule adds

The oracle runs on the old head (1a5600cf) and the new head are compared. A refusal is added where the old head was not refused and the new head is. "Verifier's reading" counts only the cases where the derived route equals the move side's route.

| Set | Cases | Refusals added | Verifier's reading | Notice of the added refusals |
|---|---|---|---|---|
| small (pairs oracle) | 18 | 0 | 0 | |
| gateway (pairs oracle) | 30 | 0 (4 Flow_5 cases that were already refused as sameLines are now also not derivable) | 0 | |
| lanes (pairs oracle) | 18 | 1 | 1 | invalidMerge |
| fuzz, seed 3037 | 360 | 12 (6 of them were alreadyMerged) | 9 | invalidMerge 8, sameLines 4 |
| fuzz, seed 1 | 1000 | 33 | 24 | invalidMerge 19, sameLines 14 |
| fuzz, seed 42 | 1000 | 32 | 25 | invalidMerge 15, sameLines 17 |
| fuzz, seed 9001 | 1000 | 32 | 21 | invalidMerge 12, sameLines 20 |
| pairs harness (ourHostDerivedRoute and pageDerivedRoute) | 696/1972/696 different-element pairs | small 0, gateway 0, lanes 1 | | invalidMerge |
| gate case table (`E3C_CASES`) | 42 | rows 27 and 28 (end move × bend move): merged -> invalidMerge | | invalidMerge |

- **Why more than the verifier's count.** The rule refuses wherever a bend point the bend side added is missing from the derived route. That includes cases where bpmn-js keeps a route that is not the move side's but has shifted or dropped the bend point: 3, 9, 7 and 11 more than the verifier's reading, for seed 3037, seed 1, seed 42 and seed 9001.
- **Why some notices are sameLines.** The flow's waypoints are no longer derived, so they merge by line, as for any underivable route before. Where both sides changed the same waypoint lines, the line merge refuses first.
- **Rows 27 and 28 of the gate table.** On the old head they merged with the re-laid route `188,120 229,120 229,140 270,140`. That route lost the moved bend point, because `removeOverlapping` drops it.

## Verdict equivalence (change 2)

The same oracle sets ran on three heads: old 1a5600cf, change 1 alone (69ba892d) and new 6c52ef98. Each run had the same uncommitted patch that logs a merged-text hash on the old and change-1 heads. The pairs harness ran on old and new; the gate case table ran on all three.

- **Change 1 head vs new head: 0 of 3426 oracle cases differ.** Compared per case: merge kind, both gates' verdicts, outcome, plan, merged, derived, oracle and side routes, today's verdict. For the pairs models the merged-text hash was compared too. Fuzz element ids are random per run, so fuzz texts are compared by routes only. The gate case table is byte-identical between change 1 and new.
- **Old head vs new head, oracle: 114 of 3426 differ.** In all 114 the plan changed from `derived` to `notDerivable` (51 move × bend, 63 bend × move): 110 new refusals plus the 4 gateway Flow_5 cases that were already refused.
- **Old head vs new head, pairs: 2 of 27,237 rows differ** beyond the placement label: lanes `move Task_Check x waypoint Flow_2`, in ourHostDerivedRoute (clean -> refused) and in pageDerivedRoute (host merged -> dropped:invalidMerge). Random ids of appended elements are normalized first. Placement changed `false -> derived` on 18/17/15 rows (ourHostDerivedRoute) and 18/17/15 (page); the lanes row went `true -> refused`.
- **Old head vs new head, gate case table:** rows 27 and 28 only.

All differences come from change 1.

## Cost, old head vs new head

Three runs, interleaved: old 1, new 1, old 2, new 2, old 3, new 3. Each run interleaves today's rules and `deriveRoutes` internally, with 9 warm runs per value. All values are medians in ms. Load average (1 min) before each run: 0.19, 0.44, 0.87, 1.04, 1.03 and 1.18. Nothing else ran.

| Nodes | Case | Old head: today / derived (runs 1, 2, 3) | Old head: added | New head: today / derived (runs 1, 2, 3) | New head: added |
|---|---|---|---|---|---|
| 500 | clean | 36/36, 38/41, 43/44 | +0, +3, +1 | 39/41, 35/36, 34/36 | +2, +1, +2 |
| 500 | route | 41/62, 46/74, 52/81 | +21, +28, +29 | 43/59, 41/50, 40/51 | +16, +9, +11 |
| 2000 | clean | 147/147, 154/165, 167/162 | +0, +11, -5 | 163/165, 152/150, 153/157 | +2, -2, +4 |
| 2000 | route | 179/261, 182/264, 191/286 | +82, +82, +95 | 198/225, 177/213, 170/193 | +27, +36, +23 |
| 500 | derivation alone (one `crossingFlowRoutes`) | 7.9, 8.1, 10.1 | | 10.0, 8.5, 8.3 | |
| 2000 | derivation alone | 33.8, 32.2, 32.1 | | 33.5, 34.4, 32.4 | |

Scans per merge with `deriveRoutes`:

| Merge | Old head | New head |
|---|---|---|
| Route case | 11 tag scans (`routeDrawing`) and 6 route-line regex passes: merge plan 3 + `flowRoutesIn(theirs)` 1 + `withFlowRoutes` on base, ours and merged 3; gate plan 3 + `flowRoutesIn(merged)` 1 | 3 tag scans (base, ours and theirs once each) and 3 regex passes (the pre-check); the gate derives nothing |
| Clean merge | the route-line pre-check in the merge and again in the gate, plus one tag scan of theirs | the pre-check once |

What remains of the route case's extra cost is about one derivation: three tag scans of a 1.1 MB text, plus re-laying the route.

- Clean merges are not slower. New clean-derived medians are 165, 150 and 157 ms, against old 147, 165 and 162. Within each new run, derived minus today is -2 to +4 ms.
- The route case outcome is `merged` on both heads: the cost spec's bend is kept.
- Noise: today's medians varied 147 to 167 ms (old) and 152 to 163 ms (new) at 2000 nodes. The route-case today medians varied 170 to 198 ms (16 %).

## Checks

- **Unit tests** (`corepack yarn vitest run --project shared --project modeler-core --project bpmn-webview`): 490 files, 10,289 passed, 1 expected fail, 50 skipped. textMerge has 146/146; `crossingFlowRoutes.spec.ts` has 13 tests (9 before).
- **Typecheck** (`corepack yarn typecheck` in libs/shared, libs/modeler-core and apps/bpmn-webview): clean.
- **eslint** on every file changed since 1a5600cf: clean.
- **Architecture spec** (`corepack yarn vitest run --project repo-checks tools/repo-checks/src/architecture.spec.ts`): 95/97 pass, the same two failures as on 1a5600cf:
  1. "a domain/ file imports no package but a pure module": `relaidFlowRoute.ts` imports bpmn-js/diagram-js. This is known and needs a port, an exception or an ADR.
  2. "@miragon/bpmn-modeler-webview resolves every relative import": `testing/coreCrossingEditMerge.ts` reaches into `libs/modeler-core/src`, as on the spike base (E0).

No new failure.

## Deviations and doubts

1. **Different elements**: see the table. The one lanes row goes from silent mix to refusal. Whether that is "worse than E0" is the owner's reading. The line is not changed.
2. **Which population the 95 % line applies to.** The frozen line names "the 18 / 14 / 18 rows and a fuzz". On that population the result is 96.8 %. The broader set of all 426 targeted cases includes 13 gateway cases that today's line merge already refuses as sameLines; that set is 93.9 %. Both are reported. Fresh seeds give 96.7 to 96.8 %.
3. **The bend rule refuses more than the verifier counted.** The verifier counted cases where the derived route equals the move side's route. The rule as decided refuses wherever an added bend point is missing (±1 px), which includes bend points bpmn-js shifted. Of the 110 new refusals, 30 are of that kind. In the oracle each of these derived routes was identical to bpmn-js, so this trades oracle-identical merges for refusals, as decision 3 says.
4. **Decision 1's oracle in the harness** is played by the harness's own `makeEdit` on the opened model in the page's modeler, with local-edit replay off. Measured: all 18/17/15 rows counted as derived. All 50 merged derived rows also match the separate oracle spec (`e3c-pairs.py`, 0 unexplained).
5. **The fuzz merged-text hash** cannot be compared across runs, because bpmn-js gives created shapes random ids. Fuzz equivalence rests on kind, verdicts and routes. Pairs and gate cases compare full texts.
6. **The worktrees** for the old and change-1 heads, under the scratchpad, carried an uncommitted 10-line patch to the oracle spec that logs `mergeKind` and `mergedHash`.

## Exact commands

All runs use Node 22 (`. ~/.nvm/nvm.sh && nvm use 22`) and `corepack yarn`. The scripts are in `spike-3037/e3c2-logs/`; the summaries are committed beside them.

- Oracle, per head (`run-oracle.sh <worktree> <label>`):
  - `VITE_ROUTE_ORACLE=1 corepack yarn vitest run --project bpmn-webview-browser --silent=false apps/bpmn-webview/src/composition/derivedRouteOracle.browser.spec.ts` (pairs and fuzz seed 3037, 360 cases).
  - The same with `VITE_ROUTE_ORACLE_ONLY=fuzz VITE_ROUTE_ORACLE_SEED=<1|42|9001> VITE_ROUTE_ORACLE_FUZZ=1000`.
- Summaries: `python3 -I spike-3037/e3c2-oracle-sets.py old new` and `python3 -I spike-3037/e3c2-verdict-diff.py <a> <b>`, both with `E3C2_LOGS=<log dir>`.
- Pairs, per head (`run-pairs.sh <worktree> <label>`): `VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^pairs$' VITE_PEER_SIM_PAIR_MODELS=<small|lanes|gateway> VITE_PEER_SIM_PAGE_STRATEGIES='^pageDerivedRoute$' corepack yarn vitest run --project bpmn-webview-browser --silent=false apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts`. The three models ran in parallel, old and new at the same time: 1654 s, load 0.9 to 3.6.
- Pairs analysis:
  - `python3 -I spike-3037/pairs-q1.py pairs-new.jsonl ourHost,ourHostDerivedRoute,pageDerivedRoute`
  - `python3 -I spike-3037/e3c-pairs.py pairs-new.jsonl oracle-new-main.log`
  - `python3 -I spike-3037/e3c2-pairs-diff.py pairs-old.jsonl pairs-new.jsonl`
- Gate cases: `E3C_CASES=1 corepack yarn vitest run --project modeler-core --silent=false libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.cases.spec.ts`
- Cost (`run-cost.sh`): `MERGE_COST=1 corepack yarn vitest run --project modeler-core --silent=false libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.cost.spec.ts`, alternating old and new heads, three times each.

Raw logs are in `/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-volute/5c4012ff-8074-4c0f-a8f8-c026f1c2d103/scratchpad/e3c2/` (`oracle-<head>-*.log`, `pairs-<head>-*.log`, `pairs-<head>.jsonl`, `cost-<head>-<run>.log`, `cases-<head>.jsonl`, `arch.log`, `unit.log`). Nothing was installed: `corepack yarn install` ran only in the worktrees.
