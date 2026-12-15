# Decision memo: rule 2 of epic #3141, a hidden BPMN page is never stale

For [#3144 [Spike] Keep a hidden BPMN page importing, or park it](https://github.com/Miragon/bpmn-modeler/issues/3144),
part of [#3141 [Epic] One source of truth for a hidden BPMN page](https://github.com/Miragon/bpmn-modeler/issues/3141).

Sources. Every argument below cites one of these, or says "read from code", "derived" (arithmetic on measured
numbers) or "not measured":

- **VS**: `spike-3144/vscode/report.md`, VS Code 1.150.0, Electron 43.8.13, Chromium 150.0.7871.250, smoke
  container under Xvfb. 18 windows, 3 per size and condition, plus 6 runs of 7 minutes. Raw data:
  `vscode/logs/run2-full.jsonl` and `run3-long.jsonl`. Section numbers refer to that report.
- **TH**: `spike-3144/theia/report.md`, Theia 1.77.0, Lumino 2.7.5, Electron 44.12.0, Chrome 152, dev build in the
  VM under Xvfb. 9 conditions × 3 runs, condition J × 3, throttle runs 3 × 7 marks. Raw data:
  `theia/matrix/`, `theia/throttle/`, `theia/logs/aggregate.json`.
- Machine: 12 vCPUs, 23 GB RAM, shared with other workloads (load average 0.8–3.2). Conditions were compared within
  one session.

## Recommendation

**Option A: the hidden page keeps importing**, like a shown page, with one change to bound its cost: **a slower
cadence while hidden**. While its page is hidden, the page waits `max(2 s, 4 × last import)` after its last import
instead of `max(300 ms, last import)`. When the page is shown, it imports the newest text at once. This is a
throttle, not a quiet period: the page is never more than one window behind, even while a co-writer keeps typing.

Rejected:

- **A'** (import while hidden only after a quiet period of 2 s). Under a continuous stream it never imports, so it
  breaks rule 2 in exactly the case it was meant for.
- **B** (park). It costs a boot on show and new lifecycle code, and it gains less than A on the criteria below.

**Confidence:**

- A over B and A': **medium-high**. Correctness was measured in both hosts, and so was A's cost in VS Code. B's boot
  was measured only through proxies.
- The cadence's numbers (2 s, factor 4): **medium-low**. They are derived from the measured import durations, and
  the cadence itself was not built or measured. The follow-up measures it before it ships.

## Criteria

| Criterion | A: keep importing | A': after a 2 s quiet period | B: park |
|---|---|---|---|
| Message delivery | Every post arrives and is handled. VS: 300/300 per minute and 2,099–2,112 per 7 min, receipt `update`, 0 undelivered or unloaded (§3). TH: 120/120 at every hop, tab and collapsed panel (M3). | Same channel, so same delivery (derived). | Not relevant: a parked page gets nothing and boots on show. |
| Page current once the stream stops | VS: byte-equal to the document while still hidden, 12/12 windows, caught up 0.43–0.55 s (500 nodes) and 2.1–2.2 s (2000) after the last edit. Show needs 0 imports (§3). TH: last change drawn while hidden, 6/6 (M3). | Current one quiet period plus one import after the stream stops: about 2.3–2.4 s (500) and 3.2–3.7 s (2000) (derived from §1b durations). **Stale for the whole stream.** | Blank until shown. |
| Cost on show | 0 imports (VS §3). With the cadence: at most one pending import, 0.27–0.69 s (500) or 1.2–1.65 s (2000) (VS §1b durations; derived). | Same as A with the cadence. | A boot. Not measured directly. Proxy: first open of A, 1.3–2.1 s (500) and 2.7–4.3 s (2000) until the first import ends (VS Appendix A). For comparison, today's catch-up import on show is 0.39–0.44 s and 1.34–1.72 s (VS §3). |
| CPU and frames of a visible BPMN tab (VS Code) | **The main cost.** All BPMN pages share one renderer (18/18 windows, VS §1). Under a peer at 5 edits/s, plain A leaves tab B stuck 27–30 s of 60 s (500) and 35.6–36.9 s (2000). Single frames last 0.4–0.68 s and 1.37–1.63 s. The renderer uses 66–80 % of a core, against 3–5 % today (§1a, §1b). With the cadence (derived, not measured): the page imports about 12–14 % (500) and 20 % (2000) of the time, so B would be stuck about 7–8 s and 12 s per minute. Each single freeze still lasts one import. | During a stream: 0 (derived). A peer that pauses just longer than 2 s gets one import per pause, the same as A with the cadence (derived). | 0 while parked (derived: a blank page does no work). |
| The VS Code workbench | Unaffected. Max frame 16.8 ms in every peer phase, because it runs in its own renderer (VS §1a). | Same. | Same. |
| Timer throttling | None in a retained tab. VS: `visibilityState` stays `visible` and the 1 s interval ticks 60/min in minutes 1 and 6 (§1c). TH tab: 21/21 probes at full rate up to 330 s. In a collapsed panel, timers run at about 1/s, and a burst's trailing import lands about 1.17 s late, but it lands (TH timings). Not measured: a minimised or occluded VS Code window (Xvfb would not hide the page). VS Code keeps `backgroundThrottling` on there (VS caveats, read from code), so all webviews would likely be throttled, and imports would be late, not lost (by analogy with TH's collapsed panel). | Same exposure, fewer imports. | Not relevant while parked. |
| Theia layout and alignToOrigin | A tab is hidden with `visibility: hidden`, not `display: none`: Theia's `webview.css` overrides Lumino (TH M2). Labels, wrapping and DI match a fresh open in 27/27 runs, and DI with alignToOrigin in 24/24, including an edit while hidden (C, D). The ADR's reason "Theia hides a widget with `display: none`" does not hold for a tab. | Same. | Avoids the question. |
| Theia collapsed bottom panel (`display: none` ancestor) | An edit while hidden with alignToOrigin on **hangs the page** in 3/3 runs plus 5 trials (F). F ran **without** the switch, so this is today's behaviour in every option: Theia reports such a page as `visible` (`webviews-main.js`, TH M2), so neither owing nor parking ever applies to it. An import alone is safe (E), and so is an edit without align (G). The bottom panel's own `hiddenMode = Scale` removed the hang in 3/3 runs (J). | Same. | Same: never parked, because Theia reports it visible. |
| Memory | The baseline is the same as today, because the page is retained either way: about 59–62 MB (500) and 254–269 MB (2000) per page (VS §1d). During an import the renderer's peak RSS doubles: 0.70–0.72 GB vs 0.34–0.35 GB (500), 1.21–1.25 GB vs 0.53–0.61 GB (2000). The JS heap after GC grew about 40–60 KB per import over 7 min (500) and was released on close. This may be a leak and was not investigated (§1d). | Fewer imports, so less growth (derived). | Frees the 59–62 / 254–269 MB per parked page (VS §1d, measured as the cost of closing A). |
| Code size | Removes `OwedPosts` (44 lines plus spec), `EditorSessionStore`'s payers, `subscribeToOwedPostEvent` and `followPageVisibility`, and, if diff panes follow the same rule, `OwedPaneFile` (42 lines plus spec) and `DiffPaneRelay.sendWhenShown` (read from code). Adds the cadence: a hidden mark on the render post and a second throttle window in `WebviewDocumentSync`, estimated at a few dozen lines plus specs (read from code, not built). | Keeps the owed-post machinery and adds a quiet timer per page. **Also keeps every guard against a stale page**, because the page is stale during a stream (derived). | Adds parking: blank the page, report `unloaded`, flush before parking, handle an open label editor and panel input, and boot on show (issue #3144, read from code). `OwedPosts` would be replaced by a park trigger. |
| Lifecycle risk | No new page state. A hidden page behaves like a shown one, one window behind at most, as a shown page already is during its 300 ms throttle. A reload while hidden would get its document and import while hidden, instead of staying blank (read from code: `postsNow` no longer owes; not run). | Keeps "alive but stale", the state the epic removes. | A new transition, live → parked → booting, with its own races: an edit in flight during the park, and #2118 on Theia's flush (read from code, not run). |
| Same behaviour across hosts | Matches IntelliJ, whose JCEF page reports no visibility and imports in the background (ADR, read from code). IntelliJ's own cost was not measured. With the cadence, IntelliJ stays unchanged, since its page counts as shown. | Differs from IntelliJ while a stream runs. | Differs from IntelliJ. |
| Undo | An outside change clears the history, in every option (issue). | Same. | Same, plus a boot. |

### Why A, in four sentences

A removes the "alive but stale" state rather than guarding against it. The measurements show its correctness
premises hold in both hosts: every message arrives, the hidden page is byte-equal to the document, and Theia keeps
a tab laid out. Its one real cost is the shared renderer. A visible BPMN tab pays for a hidden page's imports, and
the cadence bounds that payment without letting the page fall behind for more than one window. B pays a boot on
every show after an outside change and adds lifecycle states, and A' keeps the stale state for as long as a peer
types, so neither removes the bug class more cheaply.

## What would change the decision

- **The cadence does not bound the cost.** In the follow-up's measurement (the spike suite, 2000 nodes, peer at
  200 ms), B is still stuck more than 15 s per minute. Then park large diagrams (B above a size), or do the
  element-level import ([#2989](https://github.com/Miragon/bpmn-modeler/issues/2989)) first.
- **The heap growth per import is a real leak** that cannot be fixed. B, or a much wider cadence, then wins on
  memory.
- **A minimised or occluded window loses a message**, or the page stays behind after restore. This needs one run
  on a real desktop. Late imports alone would not change the decision.
- **Theia's cost differs.** Theia's renderer sharing and its import cost for large diagrams were not measured: its
  fixture had 7 elements and imported in 22 ms. If Theia shows a worse cost than VS Code, the cadence may need to be
  wider there.
- **Many hidden pages strain memory.** That argues for least-recently-used parking, which the ADR already holds in
  reserve. It works alongside A and does not replace it.
- **The element-level import (#2989) lands.** An import of a small change would then cost milliseconds, and the
  cadence could go (plain A).

## Text for the ADR's proposed section (`docs/adr/bpmn-editor-undo.md`)

This text replaces the rule 2 bullet in "Proposed: one source of truth for a hidden page"
([#3146 docs(adr): propose one source of truth for a hidden bpmn page](https://github.com/Miragon/bpmn-modeler/pull/3146)).
Once the work is built, it replaces "A hidden page imports nothing".

> - **A hidden page is never stale.** A page kept hidden is posted every render and language and imports them as a
>   shown page does, as IntelliJ's page does. Only its cadence is slower: it waits `max(2 s, 4 × last import)`
>   after an import, against `max(300 ms, last import)` when shown. When shown, it imports the newest text at once.
>   So it is never more than one window behind, even while a co-writer types. Measured in
>   [#3144](https://github.com/Miragon/bpmn-modeler/issues/3144): VS Code 1.150 and Theia 1.77 deliver every post
>   to a retained page. The page equals the document byte for byte once the stream stops, and a tab switch then
>   imports nothing. Theia hides a tab with `visibility: hidden`, so labels, wrapping and alignToOrigin DI match a
>   fresh open. Cost: all BPMN pages share one renderer, so each hidden import freezes a visible BPMN tab for its
>   length, about 0.3 s at 500 nodes and 1.2 s at 2000. Without the slower cadence, a peer at 5 edits/s froze it
>   half the time. An import doubles the renderer's peak memory. Rejected: parking (a boot of about 1.3–4.3 s on
>   show, plus lifecycle code for flush, label editing and panel input), and importing only after a quiet period
>   (stale for as long as a peer types).

## Follow-up issue (for the chosen option)

**Title:** `[Feature] Keep a hidden BPMN page importing, at a slower cadence`

**Labels:** feature, modeler-core, vscode-plugin, standalone-extension. **Parent:** #3141.

**Body:**

> Part of #3141, rule 2: a hidden page is never stale. #3144 decided it: the page keeps importing, at a slower
> cadence while hidden. The measurements are in the spike reports and in the ADR's proposed section.
>
> ## Description
>
> Since #3085 a BPMN page kept hidden is owed its document and language (`OwedPosts`) until it is shown, so it is
> alive but stale. The spike measured, in VS Code 1.150 and Theia 1.77, that a retained hidden page receives and
> handles every post, imports correctly (Theia keeps a hidden tab laid out with `visibility: hidden`), and equals
> the document once the stream stops. The cost is the shared renderer. In VS Code, a hidden page importing a peer's
> stream at 5 edits/s froze a visible BPMN tab for 27–37 s per minute, in pieces of 0.4–1.6 s.
>
> ## Proposal
>
> - The core posts renders and the language to a page kept hidden, as to a shown one. It marks a post to a kept-hidden
>   page as hidden (a field on `BpmnFileQuery` and `LanguageQuery`, or a visibility message; decide in the PR and
>   update `webview-protocol-and-sync.md`).
> - The page's import throttle uses `max(2 s, 4 × last import)` for a hidden post and `max(300 ms, last import)`
>   otherwise. When the page is shown, the core posts the newest render unmarked, and the page imports it at once
>   if it is behind.
> - `OwedPosts`, the store's payers, `subscribeToOwedPostEvent` and `followPageVisibility` go. Diff and merge panes
>   follow the same rule, so `OwedPaneFile` and `DiffPaneRelay.sendWhenShown` go too. If a pane's cost argues
>   against that, record why in the ADR.
> - The ADR's "A hidden page imports nothing" is replaced by the rule 2 text of the proposed section.
>
> ## What it means for the rest of the epic
>
> - **#3142 (commands act only on a shown diagram):** "show first" becomes cheap. A shown page has at most one
>   pending import: 0 in the spike after a stream had settled, otherwise one import of 0.3–1.7 s. The command posts
>   after the show and must run behind that import. Verify that it queues behind it in the page's serialized
>   operation queue, or wait for the page to report the document's revision. Refusing stays for Theia's collapsed
>   panel, which Theia reports as visible
>   ([#1972 Ignore a hidden Theia panel when choosing the command target](https://github.com/Miragon/bpmn-modeler/issues/1972)).
> - **#3143 (script edits without a page):** shrinks. A hidden retained page takes script edits itself, on a model
>   at most one window behind, and #3133's pin gives its sync the merge base. What remains is a page that is not
>   live: closed, torn down, or rebooting after a reload. Also the save and deploy flush, which drains the 300 ms
>   script debounce in every option.
> - **#3145 (smoke suite):** take the spike suite's delivery and equality checks. They are: the core posts N, the
>   page takes N, and the last import equals `TextDocument.getText()` while still hidden. They become a VS Code and
>   Theia smoke test. The timing parts stay out of CI.
> - Not solved here: [#2118 Check the revision before writing a flushed export that races a host update](https://github.com/Miragon/bpmn-modeler/issues/2118).
>   A hidden page can still be one window behind when Theia flushes.
>
> ## Acceptance
>
> - With a peer changing a hidden diagram every 200 ms, the hidden page's last import equals the document within
>   one hidden window after the peer stops, without showing it. Showing it then imports nothing.
> - Under the same peer, a visible BPMN tab of another file is stuck (frames over 50 ms) at most 10 s per minute at
>   500 nodes and 15 s at 2000 nodes, measured with the spike suite in the smoke container (spike: 27–30 s and
>   35–37 s without the cadence).
> - Showing a page that is behind imports once and at once, without waiting for the hidden window.
> - A reload while hidden (Reload Modeler, a plugin change) leaves a page that imports while hidden, not a blank one.
> - A heap snapshot diff over at least 200 hidden imports shows no growth that survives GC, or a leak found there
>   is fixed. The spike saw about 40–60 KB per import.
> - One run with the VS Code window minimised on a real desktop: no post is lost, and the page is current within
>   one import after restore.
> - `OwedPosts` and `OwedPaneFile` are gone, and the ADR is updated.

## Separate bug, independent of rule 2 (found by the spike)

**Title:** `[Bug] An edit in a BPMN page inside a collapsed Theia panel hangs it with alignToOrigin on`

> In Theia 1.77, a page in a collapsed bottom panel sits under an ancestor with `display: none`. Theia still reports
> it visible. With alignToOrigin on, an edit there never ends: `sendChanges → afterSync → alignElementsToOrigin →
> align → execute` loops through `queueMicrotask`, because the active layer's bbox reads 0 (#3144 Theia report,
> condition F, 3/3 runs, without the spike switch). A script tab's edit reaches that page as
> `UpdateScriptContentQuery` and syncs through the same `afterSync` (read from code, not run), so a user path
> probably exists.
>
> Fix options:
>
> - Let alignToOrigin skip an empty bbox (not tested).
> - Give Theia's bottom panel widget `hiddenMode = Scale`. Measured in 3/3 runs: it removes the hang, and layout and
>   DI stay correct.
>
> **Acceptance:** an edit (and a script tab edit) in a page inside a collapsed panel with alignToOrigin on completes,
> and the page shows correct DI when the panel opens.
