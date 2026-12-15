# Spike #3144, VS Code: a hidden retained BPMN page while a peer changes its file

Measurements 1 and 3 of [#3144 Keep a hidden BPMN page importing, or park it](https://github.com/Miragon/bpmn-modeler/issues/3144),
in a real VS Code in the smoke container (Xvfb). Throwaway spike code on branch `spike/3144-hidden-page`
in `/tmp/spike-3144`, not committed.

## Short answer

| Question | VS Code result |
|---|---|
| Does `SPIKE_HIDDEN_PAGE=import` make a hidden page import? | Yes, without any further patch. The core posted 100 % of the renders (0 owed), the hidden page got every one as a `message` event, and imported. No gate in the webview (`receiveHostFile` → `importOnArrival`) looks at visibility. |
| Do all webviews share one renderer? | The two BPMN pages (A hidden, B shown) ran in **one** renderer process in all 18 windows (same `vscode-webview://<hash>` origin). The workbench is a **separate** renderer. |
| Cost for a visible BPMN tab B (scrolling) | Without the switch: none (60.0 fps, max frame 16.8 ms). With it: **B is frozen 45–50 % of the time at 500 nodes and ~60 % at 2000 nodes**; single frames of 0.4–0.7 s (500) and 1.4–1.6 s (2000); 31–34 fps (500) and 25 fps (2000). The workbench UI (other renderer) stays at max 16.8 ms. |
| Import durations in the hidden page | 500 nodes: p50 271–325 ms, p95 321–575, max 387–691. 2000 nodes: p50 1179–1241 ms, p95 1329–1467, max 1379–1649 (ranges over 3 runs). The throttle makes it import ~50 % of the time (gap ≈ last import). |
| Chromium timer throttling after 5 min | **Not observed, and not expected here**: VS Code hides a retained webview with `visibility: hidden` on its iframe; for Chromium the page stays `visibilityState: "visible"` for the whole run, so no (intensive) background throttling applies. Minute 6 matches minute 1 in 5 of 6 long runs. rAF does not run in the hidden frame at all (0 frames), which the import does not need. A truly hidden page (minimised window) could not be produced under Xvfb, see caveats. |
| Memory | The hidden page itself (status quo) costs ~59–62 MB RSS (500 nodes) and ~254–269 MB (2000 nodes) in the shared renderer. Importing in the background raises the renderer's **peak** RSS from ~0.35 to ~0.7 GB (500) and from ~0.6 to ~1.2 GB (2000), end-of-run RSS by ~50–110 MB, and the live JS heap after GC grows during long runs (see the leak note). |
| Item 3: does a hidden retained page take and process every message? | **Yes.** Every render the core posted arrived and was taken (`receipt: update`), 300/300 per minute and 2099–2112 in the 7-min runs; the page folded them into ~1/3 (500) or ~1/12 (2000) imports, and **after the peer stopped, still hidden, its last imported text equalled the document text byte for byte and the hidden DOM showed the final label** (12/12 windows with the switch). Without the switch, nothing was posted (all owed), the page stayed at `PEER-0` and imported once on show (0.39–0.44 s / 1.3–1.7 s). |

## Setup

- **Machine**: VM, 12 vCPUs ("Common KVM processor"), 23 GB RAM, Docker 29.10.1. Other workloads ran on the
  machine (the Theia spike's agent, builds); every container run held `flock /tmp/spike-3144-docker.lock`, so no two
  container runs overlapped. Load average sampled every 30 s: 0.8–3.2 during the measured parts
  (`logs/run2-load.log`, `logs/run3-load.log`). Conditions are compared within one container session,
  interleaved (run 1: current then import, run 2: import then current, run 3: current then import).
- **Container**: the repository's smoke image (`apps/vscode-plugin/test/smoke/Containerfile`,
  `node:22.23.4-bookworm-slim`), `xvfb-run -s "-screen 0 1920x1200x24"`, VS Code window 1280×800.
- **Versions** (from Electron's `process.versions` and the extension host): VS Code **1.150.0**, Electron **43.8.13**,
  Chromium **150.0.7871.250**, V8 15.0.245.31-electron.0, Node (Electron) 24.22.3. Theia: not part of this key.
- **Fixtures**: `scripts/perf/largeBpmnModel.mjs` presets 500 (10×50, 279 KB) and 2000 (40×50, 1.14 MB). In A the
  label of `user_0_2` ("Review item 0/2") is replaced by `PEER-0`. B is a 500-node model.
- **Layout per window** (a fresh VS Code profile and workspace per window): A (`a-<size>.bpmn`) opened in group 1,
  then `notes.txt` opened in group 1, so A is retained behind it; B (`b-500.bpmn`) opened beside (group 2) and
  visible. Checked through the API: group 1 active tab `notes.txt`, group 2 `b-500.bpmn`. The hidden A iframe:
  `display: inline; visibility: hidden; width 922 px` (the layout is kept, unlike Theia's `display: none`).
- **The peer**: a timer in the smoke driver extension (inside the extension host, so the test's round trips do
  not distort it) applies a `WorkspaceEdit` every 200 ms that renames `PEER-<n>` to `PEER-<n+1>` in A's
  `TextDocument` (an outside change from another extension, like a collaborative peer; A becomes dirty, nothing is
  written to disk). `applyEdit` took 2–6 ms. 300 edits per 60 s, 2099–2112 per 7 min, 0 skipped, 0 failed.
- **Conditions**: (i) no peer, 30 s, B scrolling (measured in every window, so 6 baselines per size); (ii) peer,
  current behaviour (no env), 60 s; (iii) peer with `SPIKE_HIDDEN_PAGE=import` in the extension host's
  environment, 60 s. 3 windows per size and condition. Long runs: (iii) for 7 min per size, B idle, three per size
  (one in the first session, two in the second; in one of those the window was "hidden", which turned out not to
  hide the page, see caveats).
- **B busy**: Playwright `mouse.wheel(0, ±60)` over B's canvas every ~16 ms (direction flips every 25 wheels), real
  input through Chromium, so bpmn-js scrolls the canvas.

## How it was measured

- **Frame times**: a probe injected through Playwright (CDP) into B's page, A's page and the workbench page records
  each `requestAnimationFrame` delta, a 1 s `setInterval`'s ticks, `message` events by `data.type`, and
  `visibilitychange`. "Stuck" = the sum of frame deltas over 50 ms, i.e. the time B showed no new frame for more than
  three vsyncs.
- **Imports**: spike instrumentation in `WebviewDocumentSync.importText` logs start/end (`Date.now()`), revision,
  and the `PEER-n` token of each imported text to the page's global; latency = import end − the peer's edit time
  of that token (same machine clock). `BpmnDocumentSession.receiveHostFile` logs each received render and its
  receipt. In the core, `BpmnModelerService.display` counts each render's outcome per editor (`sent`, `owed`,
  `unloaded`, `undelivered`); the driver reads that counter.
- **Processes and memory**: Electron's `app.getAppMetrics()` (pid, type, working set = RSS, CPU) and every
  frame's `osProcessId` via `webContents.getAllWebContents()[].mainFrame.framesInSubtree`, evaluated in Electron's
  main process. JS heap through a CDP session on the webview's out-of-process frame (`Runtime.getHeapUsage`
  before and after `HeapProfiler.collectGarbage`, `Performance.getMetrics` for DOM nodes); all frames of a renderer
  share one isolate, so this is the heap of A and B together. A page's own cost: the renderer with A shown (after
  GC), then A reverted and closed, measured 3 s and 8 s later.
- **Item 3 equality**: after the peer stopped, wait until the hidden page's last import carries the last token
  (or 20 s), then compare the page's last imported text with the document text from the extension host
  (`TextDocument.getText()`), and read the label of `user_0_2` from the hidden page's SVG, all without showing A.
  Then show A (`vscode.open`, column 1) and measure what it still imports.

## Results, condensed (ranges over the 3 runs; per-window tables below)

### 1a. Frame times of the visible tab B while its canvas scrolls

| size | condition | windows | fps | B frame p50 / p95 / p99 ms | B max frame ms | B stuck (frames > 50 ms) | workbench max frame ms |
|---|---|---|---|---|---|---|---|
| 500 | (i) no peer | 6 × 30 s | 59.7–59.8 | 16.7 / 16.7–16.8 / 16.8 | 117–167 (one per window) | 0.1–0.2 s of 30 s | 67–100 |
| 500 | (ii) peer, current | 3 × 60 s | 60.0 | 16.7 / 16.7–16.8 / 16.8 | 16.8 | 0 | 16.8 |
| 500 | (iii) peer, import | 3 × 60 s | **30.9–34.4** | 16.7 / 50–67 / **283–433** | **400–683** | **27.2–30.3 s of 60 s** | 16.8 |
| 2000 | (i) no peer | 6 × 30 s | 58.8–59.4 | 16.7 / 16.7–16.8 / 16.8 | 333–617 (one per window) | 0.3–0.6 s of 30 s | 67–100 |
| 2000 | (ii) peer, current | 3 × 60 s | 60.0 | 16.7 / 16.7 / 16.8 | 16.8 | 0 | 16.8 |
| 2000 | (iii) peer, import | 3 × 60 s | **24.6–25.5** | 16.7 / 16.8 / **1167–1200** | **1367–1633** | **35.6–36.9 s of 60 s** | 16.8 |

The frame percentiles count frames, not time: in (iii) B runs at 60 fps between imports and then shows nothing for
the length of one import of A. The "stuck" column is the time-weighted view. In (i) the one long frame per window
is the start of scrolling; it is not in (ii), whose phase starts with B already scrolling.
In the long runs, with B idle, B is just as stuck: 26.7–30.7 s per minute (500) and 34.6–37.4 s per minute (2000).
Any input to B (typing in its properties panel, a drag) would wait up to one import of A.

### 1b. Imports in the hidden page A (condition iii, 60 s)

| size | imports / min | import duration p50 / p95 / max ms | latency edit → import end p50 / p95 / max ms | gap between imports p50 ms | page busy importing | caught up after the peer stopped |
|---|---|---|---|---|---|---|
| 500 | 81–104 | 271–325 / 321–575 / 387–691 | 379–476 / 479–777 / 594–836 | 300–366 | 48–49 % | 426–547 ms |
| 2000 | 25–26 | 1179–1241 / 1329–1467 / 1379–1649 | 1319–1396 / 1471–1676 / 2194–2268 | 1179–1241 | 52–53 % | 2130–2231 ms |

The throttle (`max(300 ms, last import)`) holds: the gap equals 300 ms at 500 nodes and the last import's
duration at 2000 nodes, so a peer at 5 edits/s keeps a hidden page importing about half of the time.

CPU (Electron `percentCPUUsage` over the 60 s peer phase; Electron divides by the 12 logical cores, × 12 gives
the share of one core): shared webview renderer (ii) 3–5 % of a core, (iii) **66–69 % (500) and 78–80 % (2000)
of a core**. Extension host (ii) 2–5 %, (iii) 4–10 % of a core (it posts the 279 KB / 1.14 MB text 5 times a
second). Workbench renderer: 5–8 % vs 9–17 % of a core.

### 1c. Timer throttling over 7 minutes (condition iii, B idle)

Minute 1 vs minute 6 of each long run (A hidden for the whole run, the peer at 200 ms throughout):

| size | run | imports min 1 → 6 | duration p50 ms min 1 → 6 | latency p50 / p95 ms min 1 → 6 | A's 1 s interval: ticks/min min 1 → 6 | A visibilityState | A rAF frames |
|---|---|---|---|---|---|---|---|
| 500 | session 1 | 102 → 80 | 273 → 344 | 400/486 → 501/681 | 60 → 60 | visible | 0 |
| 500 | session 2, window.hide() | 103 → 103 | 274 → 264 | 388/488 → 381/478 | 61 → 60 | visible | 0 |
| 500 | session 2 | 103 → 99 | 274 → 276 | 397/497 → 402/547 | 60 → 60 | visible | 0 |
| 2000 | session 1 | 20 → 19 | 1530 → 1601 | 1637/1866 → 1710/1968 | 45 → 47 | visible | 0 |
| 2000 | session 2, window.hide() | 25 → 24 | 1210 → 1229 | 1317/1476 → 1305/1627 | 55 → 52 | visible | 0 |
| 2000 | session 2 | 26 → 24 | 1165 → 1204 | 1269/1452 → 1330/1689 | 56 → 53 | visible | 0 |

No throttling signature: a throttled timer would show as ticks per minute dropping toward 1 (intensive
throttling aligns wake-ups to 1 min) and as latency jumping by tens of seconds; neither happens. The 1 s interval
loses ticks at 2000 nodes from minute 1 on (45–56 per minute, max gap 2.1–2.9 s) because a 1.2–1.6 s import
blocks the page's thread, not because of throttling. The one slower minute 6 (500, session 1: +26 % duration)
is not repeated in the two runs of session 2; it coincides with the retained heap growth below and a load
average of ~3.2, so I cannot attribute it. `visibilityState` stays `"visible"` in A and in the workbench for
the whole run; `requestAnimationFrame` never fires in the hidden A (0 frames in every window), so Chromium does
not render it, while timers and messages run normally.

### 1d. Memory

The shared webview renderer (A and B), during and at the end of the 60 s peer phase:

| size | condition | RSS at start MB | RSS at end MB | peak RSS MB | JS heap before → after GC MB | Blink heap after GC MB |
|---|---|---|---|---|---|---|
| 500 | (ii) current | 339–352 | 261–265 | 340–352 | 30–31 → 30 | 58 |
| 500 | (iii) import | 341–377 | 315–319 | **699–721** | 44–66 → 39–41 | 59–60 |
| 2000 | (ii) current | 521–608 | 382–407 | 528–614 | 44–45 → 43 | 135 |
| 2000 | (iii) import | 606–613 | 455–518 | **1207–1251** | 114–140 → 57–58 | 124–127 |

The peak in (ii) is the boot of A and B; in (iii) each import builds the new diagram while the old one is still
alive, which doubles the peak.

What one page of A costs (A shown and caught up, after GC, then A closed; RSS 8 s after the close):

| size | condition | renderer RSS with A → without A MB | JS heap with → without A MB | Blink heap with → without A MB | DOM nodes with → without A |
|---|---|---|---|---|---|
| 500 | (ii) current | 282–286 → 220–227 (**−59 to −62**) | 32 → 18 | 58 → 32 | 28 397 → 15 656 |
| 500 | (iii) import, 60 s | 318–322 → 226–232 (−88 to −95) | 37–40 → 18 | 60–61 → 31–32 | 31 313 → 15 656 |
| 500 | (iii) import, 7 min | 399–421 → 239–243 (−160 to −178) | **66–81** → 18 | 61 → 31 | 31 313 → 15 656 |
| 2000 | (ii) current | 491–501 → 228–237 (**−254 to −269**) | 50–56 → 18 | 135–155 → 34 | 87 381 → 15 656 |
| 2000 | (iii) import, 60 s | 476–511 → 233–237 (−242 to −278) | 57–58 → 18 | 142–143 → 32 | 76 523 → 15 656 |
| 2000 | (iii) import, 7 min | 555–583 → 241–248 (−311 to −335) | **80–85** → 18 | 142–145 → 31–34 | 76 523 → 15 656 |

The status quo cost of a hidden 500-node (279 KB) page, ~60 MB, matches the issue's "about 54 MB per hidden
281 KB diagram".

**Possible leak per import (not investigated)**: in the 7-minute runs the live JS heap after a forced GC
grows steadily while A imports, e.g. 49.9 → 55.7 → 58.7 → 60.3 → 71.5 → 73.6 → 90.4 MB (500, minute 1–7) and
49.3 → 76.3 MB in the other 500-node run; 2000-node runs are noisier (66.6 → 93.5–119.9 MB, 95.8 → 94.2 MB).
Closing A releases it (back to 18 MB), so it belongs to A's page. That is roughly 40–60 KB retained per import
at 500 nodes. The spike's own instrumentation keeps about 250 bytes per received render plus the last text, far
less. Worth a heap snapshot diff before option A ships; one long run per size and session is too little to call
it a leak.

### 3. Does a hidden retained page take and process every message?

| size | condition | windows | renders the core posted / owed | `message` events in A | taken by `receiveHostFile` (receipt) | imports | after stop, still hidden: last import == document | label in A's DOM | on show |
|---|---|---|---|---|---|---|---|---|---|
| 500 | (ii) current | 3 | 0 / 300–301 | 0 | 0 | 0 | no (stale at `PEER-0`) | `PEER-0` | 1 import, 392–436 ms; label right 632–738 ms after `vscode.open` |
| 500 | (iii) import | 3 | 300–301 / 0 | 300–301 | 300–301 (`update`) | 81–104 | **yes** (byte-equal) | `PEER-<last>` | 0 imports; label already right (211–254 ms, measurement round trip) |
| 500 | (iii) 7 min | 3 | 2099–2108 / 0 | same | same (`update`) | 647–723 | **yes** | `PEER-<last>` | 0 imports |
| 2000 | (ii) current | 3 | 0 / 300–301 | 0 | 0 | 0 | no | `PEER-0` | 1 import, 1343–1719 ms; label right 1994–2460 ms after `vscode.open` |
| 2000 | (iii) import | 3 | 303–306 / 0 | 303–306 | 303–306 (`update`) | 25–27 | **yes** | `PEER-<last>` | 0 imports; 560–635 ms |
| 2000 | (iii) 7 min | 3 | 2102–2112 / 0 | same | same (`update`) | 140–171 | **yes** | `PEER-<last>` | 0 imports |

- In VS Code 1.150 a hidden webview with `retainContextWhenHidden` receives every `postMessage`; none was lost or
  refused (`undelivered` 0, `unloaded` 0), none came back stale. The page processes each one: it records the
  revision and folds the texts into the newest (the throttle), so every render leaves its mark, and the last one
  is always imported.
- The hidden page wrote nothing back: the document changed exactly once per peer edit (driver's
  `onDidChangeTextDocument` count = edits in all windows), so its imports caused no `SyncDocumentCommand` edit.
- No import failed (0 of ~2 900).

## What this means for the decision (VS Code only)

- Option A works in VS Code as far as correctness goes: no other gate, every message arrives, and the hidden page
  is exactly current once the stream stops (within 0.4–0.6 s at 500 nodes, 2.1–2.2 s at 2000 nodes), so a tab
  switch needs no import.
- Its cost lands on the **other BPMN tabs**, not on VS Code itself: all of the extension's BPMN pages share one
  renderer thread, so a hidden page importing a stream of outside changes freezes the visible diagram for about
  half of the time, in 0.3–0.7 s (500) or 1.2–1.6 s (2000) pieces, and burns 0.7–0.8 of a core. Under the status
  quo (ii) the same stream costs B nothing.
- Chromium's timer throttling is not the risk in VS Code: the hidden page is not a hidden document for
  Chromium. That cuts both ways: nothing slows the hidden page's imports down, and nothing protects the visible
  page from them.
- The issue's variant "import while hidden only after a quiet period (e.g. 2 s)" was not measured. With a peer at
  200 ms it would not import at all until the peer stops, then once (0.3–0.4 s / 1.2–1.7 s, the on-show import
  times above); a peer that pauses every few seconds would cost one import per pause.
- Option B's boot cost on show was not measured here (no parking exists to measure). The closest numbers: the
  status quo's catch-up on show, one import of 0.39–0.44 s (500) and 1.3–1.7 s (2000), the label right
  0.63–0.74 s and 2.0–2.5 s after `vscode.open`; and opening A from scratch in the setup, 1.3–2.1 s (500) and
  2.7–4.3 s (2000) until the first import ended.

## Caveats and what was not measured

- **A Chromium-hidden page was not produced.** For the "after 5 minutes" question I added long runs with the VS Code
  window hidden (`BrowserWindow.hide()` in Electron's main process; `isVisible()` then reported `false`). Under Xvfb
  without a window manager this did not change `document.visibilityState` (stayed `"visible"` in the workbench and in
  A) and B's rAF kept running, so those two runs are effectively more "window shown" runs and are labelled as such
  in the tables. VS Code 1.150 keeps Electron's `backgroundThrottling` on for normal workbench windows (it disables
  it only for its sessions windows, from `mainImpl.js`), so on a desktop a minimised or occluded VS Code window
  would likely make every webview hidden and throttled, shown and hidden tabs alike. That case is not measured.
- B scrolling is driven by Playwright wheel events at ~60/s; the frame recorder itself costs a little in B. Both are
  the same in all conditions.
- CPU percentages are Electron's `percentCPUUsage` (normalised to 12 cores by Electron); × 12 is my conversion.
  The import busy fraction (48–53 %) is measured directly and supports the order of magnitude.
- `performance.memory` in the pages is Chromium's coarse value and is only kept in the raw data; the tables use
  CDP `Runtime.getHeapUsage` on the webview renderer and Electron's working set.
- The two BPMN pages were checked for sharing a process; other webviews of the extension (DMN, Form, the Deploy view)
  were not opened. A and B had the same `vscode-webview://<hash>` origin, which suggests the origin, and with it the
  process, is per extension, not per editor type; not verified.
- The peer's change is a `WorkspaceEdit` from another extension (the document becomes dirty); a write on disk while
  the document is clean was not measured.
- The machine ran other workloads (load average 0.8–3.2 during measurements). Conditions were interleaved inside one
  container session to keep that comparable; the absolute numbers of session 1 (short runs) and session 2 (long runs)
  differ a little (2000-node imports 1.5 s in session 1's long run vs 1.2 s in session 2).
- An operator error: one attempt of the long runs started the container runner from
  `/home/dev/orca/workspaces/bpmn-modeler/waspfish` (my backgrounded `cd` did not apply), so it mounted that worktree
  read-only, built it, found no spike suite and exited after 130 s. It created only the empty
  `test-results/vscode-smoke` there (the folder did not exist before, judging by its creation time), which I
  removed again (`rmdir`). Nothing else was written there. The rerun used absolute paths.

## Spike patch (uncommitted in /tmp/spike-3144)

The switch commit `043e2aa9` was sufficient; I only added instrumentation and the harness:

- `libs/editor-chrome/src/document/service/webviewDocumentSync.ts`: logs each import (start, end, revision, `PEER-n`
  token, `visibilityState`) and the last imported text to `globalThis.__spike3144`.
- `apps/bpmn-webview/src/service/documentSession.ts`: logs each `BpmnFileQuery` the page takes, with its receipt, to
  `globalThis.__spike3144Received`.
- `libs/modeler-core/src/modeler/bpmn/service/BpmnModelerService.ts`: counts each render's outcome per editor in
  `globalThis.__spike3144Renders` (extension host).
- `apps/vscode-plugin/test/smoke/support/driver/extension.cjs`: driver operations `startPeer` / `stopPeer` (the
  200 ms `WorkspaceEdit` peer) and `spikeHost` (render counters, env, VS Code version, tab groups).
- `apps/vscode-plugin/test/smoke/run-in-container.mjs`: forwards `SPIKE_*` durations into the container.
- `apps/vscode-plugin/test/smoke/spike-hidden-page.smoke.test.ts` (new): the suite. It launches one VS Code window
  per measurement through `VsCodeSession.launch` and sets `SPIKE_HIDDEN_PAGE=import` in the launching process's
  environment only for the (iii) windows (Electron and the extension host inherit it; the host reported
  `env: "import"` / `null` per window). It is not listed in `.github/vscode-smoke-suites.json`; the repo check
  would flag it on push, the container run does not need it.

Not mine, in the same worktree (the Theia spike): `apps/vscode-plugin/src/shared/adapter/out/VsCodeEditorHandle.ts`
(`SPIKE_POST_LOG`, inactive here), `apps/bpmn-webview/src/composition/bootstrap.ts`,
`libs/standalone-extension/...`. Those were in the tree my containers built (`logs/run2-tree.diff`,
`logs/run3-tree.diff`) and did not affect these runs.

## Commands run

Every container command ran under the lock, from `/tmp/spike-3144`:

```bash
# exploration (500 nodes, 10 s / 20 s) and validation (2000 nodes, 10 s / 20 s, one 2-min long run)
SPIKE_RUNS=1 SPIKE_SIZES=500 SPIKE_BASE_S=10 SPIKE_PEER_S=20 SPIKE_LONG_SIZES=, VSCODE_SMOKE_FILTER=spike-hidden-page \
  flock /tmp/spike-3144-docker.lock node apps/vscode-plugin/test/smoke/run-in-container.mjs
SPIKE_RUNS=1 SPIKE_SIZES=2000 SPIKE_BASE_S=10 SPIKE_PEER_S=20 SPIKE_LONG_S=120 SPIKE_LONG_SIZES=500 \
  VSCODE_SMOKE_FILTER=spike-hidden-page flock /tmp/spike-3144-docker.lock node apps/vscode-plugin/test/smoke/run-in-container.mjs

# session 1: 3 runs x 2 sizes x 2 envs (30 s baseline + 60 s peer each), then one 7-min long run per size
SPIKE_RUNS=3 SPIKE_SIZES=500,2000 SPIKE_BASE_S=30 SPIKE_PEER_S=60 SPIKE_LONG_S=420 SPIKE_LONG_SIZES=500,2000 \
  VSCODE_SMOKE_FILTER=spike-hidden-page flock /tmp/spike-3144-docker.lock node apps/vscode-plugin/test/smoke/run-in-container.mjs

# session 2: 7-min long runs per size, window "hidden" then shown
SPIKE_SKIP_SHORT=1 SPIKE_LONG_S=420 SPIKE_LONG_SIZES=500,2000 SPIKE_LONG_MODES=hidden,shown VSCODE_SMOKE_FILTER=spike-hidden-page \
  flock /tmp/spike-3144-docker.lock node /tmp/spike-3144/apps/vscode-plugin/test/smoke/run-in-container.mjs

# tables
python3 analyze.py logs/run2-full.jsonl; python3 analyze.py logs/run3-long.jsonl
```

The first container run also built the smoke image (`localhost/bpmn-modeler-vscode-smoke:cd3b3ad6d02f`). Each run
installs (22–31 s) and builds (97–104 s) the working tree inside the container.

## Files (all under this folder)

- `report.md`: this report.
- `logs/run2-full.jsonl`, `logs/run3-long.jsonl`: one JSON line per window with everything measured (raw stats,
  process lists, heaps, counters). `logs/run0-explore.jsonl`, `logs/run1-validate.jsonl`: the trial runs (consistent,
  not used in the tables).
- `logs/run2-tables.md`, `logs/run3-tables.md`: the per-window tables (also appended below).
- `logs/*.log`: container output; `logs/run*-load.log`: load average every 30 s; `logs/run*-tree.diff`: the tree each
  session built.
- `analyze.py`, `spike-hidden-page.smoke.test.ts`, `spike-vscode.diff`: the analysis, a copy of the suite and the
  diff of my changes to tracked files.

## Appendix A: per-window tables, session 1 (short runs and two long runs)

windows: 14, failed: 0

### Setup

| size | env | run | open A ms | open B ms | A, B pid | workbench pid | A hidden: iframe style |
|---|---|---|---|---|---|---|---|
| 500 | current | 1 | 1416 | 1089 | 2699, 2699 | 2522 | display=inline visibility=hidden w=922 |
| 500 | import | 1 | 1749 | 990 | 3034, 3034 | 2858 | display=inline visibility=hidden w=922 |
| 2000 | current | 1 | 3081 | 1374 | 3361, 3361 | 3188 | display=inline visibility=hidden w=922 |
| 2000 | import | 1 | 3241 | 1299 | 3697, 3697 | 3520 | display=inline visibility=hidden w=922 |
| 500 | import | 2 | 1297 | 1010 | 4031, 4031 | 3854 | display=inline visibility=hidden w=922 |
| 500 | current | 2 | 1475 | 1140 | 4359, 4359 | 4186 | display=inline visibility=hidden w=922 |
| 2000 | import | 2 | 3305 | 1337 | 4696, 4696 | 4518 | display=inline visibility=hidden w=922 |
| 2000 | current | 2 | 3531 | 1355 | 5027, 5027 | 4850 | display=inline visibility=hidden w=922 |
| 500 | current | 3 | 1839 | 1212 | 5359, 5359 | 5183 | display=inline visibility=hidden w=922 |
| 500 | import | 3 | 2073 | 1345 | 5687, 5687 | 5512 | display=inline visibility=hidden w=922 |
| 2000 | current | 3 | 3890 | 1517 | 6018, 6018 | 5845 | display=inline visibility=hidden w=922 |
| 2000 | import | 3 | 3000 | 1550 | 6352, 6352 | 6175 | display=inline visibility=hidden w=922 |
| 500 | import | 1 long | 1365 | 1102 | 6685, 6685 | 6507 | display=inline visibility=hidden w=922 |
| 2000 | import | 1 long | 4332 | 1493 | 7018, 7018 | 6841 | display=inline visibility=hidden w=922 |

### B frame times (rAF deltas in B's page while B's canvas scrolls), per window

| size | condition | run | frames | fps | p50 ms | p95 ms | p99 ms | max ms | >50 ms | >250 ms | stuck s / total s | workbench max ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 500 | (i) no peer, window w/o env | 1 | 1815 | 59.8 | 16.7 | 16.8 | 16.8 | 116.7 | 1 | 0 | 0.1 / 30.3 | 66.7 |
| 500 | (i) no peer, window w/o env | 2 | 1816 | 59.8 | 16.7 | 16.7 | 16.8 | 133.3 | 1 | 0 | 0.1 / 30.4 | 83.4 |
| 500 | (i) no peer, window w/o env | 3 | 1819 | 59.8 | 16.7 | 16.8 | 16.8 | 133.3 | 1 | 0 | 0.1 / 30.4 | 100 |
| 500 | (i) no peer, window w/ env | 1 | 1815 | 59.7 | 16.7 | 16.7 | 16.8 | 150 | 1 | 0 | 0.1 / 30.4 | 100 |
| 500 | (i) no peer, window w/ env | 2 | 1813 | 59.7 | 16.7 | 16.7 | 16.8 | 150 | 1 | 0 | 0.1 / 30.3 | 83.4 |
| 500 | (i) no peer, window w/ env | 3 | 1814 | 59.7 | 16.7 | 16.8 | 16.8 | 166.8 | 1 | 0 | 0.2 / 30.4 | 99.9 |
| 500 | (ii) peer, current | 1 | 3603 | 60.0 | 16.7 | 16.7 | 16.8 | 16.8 | 0 | 0 | 0.0 / 60.0 | 16.8 |
| 500 | (ii) peer, current | 2 | 3604 | 60.0 | 16.7 | 16.8 | 16.8 | 16.8 | 0 | 0 | 0.0 / 60.1 | 16.8 |
| 500 | (ii) peer, current | 3 | 3603 | 60.0 | 16.7 | 16.7 | 16.8 | 16.8 | 0 | 0 | 0.0 / 60.0 | 16.8 |
| 500 | (iii) peer, import | 1 | 2074 | 34.4 | 16.7 | 50 | 283.4 | 400 | 103 | 52 | 27.2 / 60.2 | 16.8 |
| 500 | (iii) peer, import | 2 | 1853 | 30.9 | 16.7 | 66.7 | 433.3 | 683.3 | 101 | 72 | 30.3 / 60.0 | 16.8 |
| 500 | (iii) peer, import | 3 | 1994 | 33.2 | 16.7 | 50 | 316.7 | 400.1 | 99 | 80 | 27.9 / 60.0 | 16.8 |
| 2000 | (i) no peer, window w/o env | 1 | 1816 | 59.3 | 16.7 | 16.8 | 16.8 | 350.1 | 1 | 1 | 0.3 / 30.6 | 100 |
| 2000 | (i) no peer, window w/o env | 2 | 1819 | 59.3 | 16.7 | 16.8 | 16.8 | 383.4 | 1 | 1 | 0.4 / 30.7 | 100.1 |
| 2000 | (i) no peer, window w/o env | 3 | 1820 | 58.8 | 16.7 | 16.7 | 16.8 | 616.6 | 1 | 1 | 0.6 / 30.9 | 100 |
| 2000 | (i) no peer, window w/ env | 1 | 1816 | 59.4 | 16.7 | 16.7 | 16.8 | 333.4 | 1 | 1 | 0.3 / 30.6 | 66.6 |
| 2000 | (i) no peer, window w/ env | 2 | 1818 | 59.3 | 16.7 | 16.7 | 16.8 | 400 | 1 | 1 | 0.4 / 30.7 | 100 |
| 2000 | (i) no peer, window w/ env | 3 | 1816 | 59.3 | 16.7 | 16.7 | 16.8 | 349.9 | 1 | 1 | 0.3 / 30.6 | 100 |
| 2000 | (ii) peer, current | 1 | 3603 | 60.0 | 16.7 | 16.7 | 16.8 | 16.8 | 0 | 0 | 0.0 / 60.0 | 16.8 |
| 2000 | (ii) peer, current | 2 | 3604 | 60.0 | 16.7 | 16.7 | 16.8 | 16.8 | 0 | 0 | 0.0 / 60.1 | 16.8 |
| 2000 | (ii) peer, current | 3 | 3603 | 60.0 | 16.7 | 16.7 | 16.8 | 16.8 | 0 | 0 | 0.0 / 60.0 | 16.8 |
| 2000 | (iii) peer, import | 1 | 1505 | 24.6 | 16.7 | 16.8 | 1166.6 | 1366.6 | 51 | 33 | 36.9 / 61.1 | 16.8 |
| 2000 | (iii) peer, import | 2 | 1541 | 25.4 | 16.7 | 16.8 | 1183.3 | 1500 | 49 | 29 | 35.8 / 60.6 | 16.8 |
| 2000 | (iii) peer, import | 3 | 1543 | 25.5 | 16.7 | 16.8 | 1200 | 1633.2 | 47 | 29 | 35.6 / 60.6 | 16.8 |

### Imports in hidden A during the peer (condition iii), per window

| size | run | edits | imports | imports/min | duration p50/p95/max ms | latency edit->import end p50/p95/max ms | gap p50 ms | busy % | settled after stop ms |
|---|---|---|---|---|---|---|---|---|---|
| 500 | 1 | 301 | 104 | 103.3 | 271/321/406 | 379/479/594 | 300 | 48 | 443 |
| 500 | 2 | 300 | 81 | 80.7 | 325/575/691 | 476/777/836 | 366 | 49 | 426 |
| 500 | 3 | 301 | 98 | 97.3 | 291/357/387 | 425/532/722 | 300 | 48 | 547 |
| 2000 | 1 | 306 | 27 | 26.4 | 1179/1329/1379 | 1319/1471/2268 | 1179 | 53 | 2231 |
| 2000 | 2 | 303 | 26 | 25.7 | 1217/1395/1508 | 1350/1535/2246 | 1225 | 52 | 2130 |
| 2000 | 3 | 303 | 25 | 24.7 | 1241/1467/1649 | 1396/1676/2194 | 1241 | 53 | 2174 |

### Item 3: messages the core posted to hidden A vs what A took and processed (peer phase)

| size | env | run | long | peer edits | core: sent / owed | page: message events | page: received (receipts) | imports | model == document after stop | rendered label | doc token | on show: imports, label after ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 500 | current | 1 |  | 301 | 0 / 301 | 0 | 0 {} | 0 | False | PEER-0 | 301 | 1, 632 (import ms [392]) |
| 500 | current | 2 |  | 300 | 0 / 300 | 0 | 0 {} | 0 | False | PEER-0 | 300 | 1, 738 (import ms [406]) |
| 500 | current | 3 |  | 300 | 0 / 300 | 0 | 0 {} | 0 | False | PEER-0 | 300 | 1, 650 (import ms [436]) |
| 500 | import | 1 |  | 301 | 301 / 0 | 301 | 301 {'update': 301} | 104 | True | PEER-301 | 301 | 0, 231 (import ms []) |
| 500 | import | 2 |  | 300 | 300 / 0 | 300 | 300 {'update': 300} | 81 | True | PEER-300 | 300 | 0, 211 (import ms []) |
| 500 | import | 3 |  | 301 | 301 / 0 | 301 | 301 {'update': 301} | 98 | True | PEER-301 | 301 | 0, 254 (import ms []) |
| 500 | import | 1 | y | 2099 | 2099 / 0 | 2099 | 2099 {'update': 2099} | 647 | True | PEER-2099 | 2099 | 0, 458 (import ms []) |
| 2000 | current | 1 |  | 300 | 0 / 300 | 0 | 0 {} | 0 | False | PEER-0 | 300 | 1, 1994 (import ms [1343]) |
| 2000 | current | 2 |  | 301 | 0 / 301 | 0 | 0 {} | 0 | False | PEER-0 | 301 | 1, 2460 (import ms [1719]) |
| 2000 | current | 3 |  | 300 | 0 / 300 | 0 | 0 {} | 0 | False | PEER-0 | 300 | 1, 2115 (import ms [1389]) |
| 2000 | import | 1 |  | 306 | 306 / 0 | 306 | 306 {'update': 306} | 27 | True | PEER-306 | 306 | 0, 560 (import ms []) |
| 2000 | import | 2 |  | 303 | 303 / 0 | 303 | 303 {'update': 303} | 26 | True | PEER-303 | 303 | 0, 635 (import ms []) |
| 2000 | import | 3 |  | 303 | 303 / 0 | 303 | 303 {'update': 303} | 25 | True | PEER-303 | 303 | 0, 568 (import ms []) |
| 2000 | import | 1 | y | 2102 | 2102 / 0 | 2102 | 2102 {'update': 2102} | 140 | True | PEER-2102 | 2102 | 0, 1103 (import ms []) |

### CPU of the shared webview renderer and the extension host over the peer phase

Electron `percentCPUUsage` since the call right before the peer started (Electron divides by the 12 logical cores).

| size | env | run | webview renderer % | x12 = % of one core | extension host % | workbench renderer % |
|---|---|---|---|---|---|---|
| 500 | current | 1 | 0.33 | 4 | 0.20 | 0.57 |
| 500 | current | 2 | 0.32 | 4 | 0.22 | 0.50 |
| 500 | current | 3 | 0.40 | 5 | 0.25 | 0.57 |
| 500 | import | 1 | 5.48 | 66 | 0.32 | 0.79 |
| 500 | import | 2 | 5.76 | 69 | 0.45 | 1.04 |
| 500 | import | 3 | 5.70 | 68 | 0.42 | 0.93 |
| 2000 | current | 1 | 0.23 | 3 | 0.38 | 0.46 |
| 2000 | current | 2 | 0.35 | 4 | 0.44 | 0.56 |
| 2000 | current | 3 | 0.36 | 4 | 0.44 | 0.64 |
| 2000 | import | 1 | 6.63 | 80 | 0.80 | 1.34 |
| 2000 | import | 2 | 6.47 | 78 | 0.74 | 1.45 |
| 2000 | import | 3 | 6.49 | 78 | 0.70 | 1.35 |

### Memory of the shared webview renderer (A and B in it)

| size | env | run | RSS at start MB | RSS end of peer MB | peak MB | JS heap end before GC MB | JS heap after GC MB | Blink (embedder) after GC MB | DOM nodes |
|---|---|---|---|---|---|---|---|---|---|
| 500 | current | 1 | 339 | 264 | 340 | 31 | 30 | 58 | 31323 |
| 500 | current | 2 | 340 | 265 | 341 | 30 | 30 | 58 | 31323 |
| 500 | current | 3 | 352 | 261 | 352 | 31 | 30 | 58 | 31323 |
| 500 | import | 1 | 377 | 319 | 699 | 66 | 41 | 59 | 34072 |
| 500 | import | 2 | 352 | 315 | 721 | 54 | 39 | 60 | 34072 |
| 500 | import | 3 | 341 | 316 | 702 | 44 | 40 | 59 | 34072 |
| 2000 | current | 1 | 608 | 407 | 614 | 45 | 43 | 135 | 76533 |
| 2000 | current | 2 | 521 | 382 | 528 | 44 | 43 | 135 | 76533 |
| 2000 | current | 3 | 606 | 406 | 614 | 44 | 43 | 135 | 76533 |
| 2000 | import | 1 | 613 | 474 | 1239 | 131 | 58 | 124 | 87382 |
| 2000 | import | 2 | 606 | 455 | 1207 | 114 | 57 | 127 | 76536 |
| 2000 | import | 3 | 609 | 518 | 1251 | 140 | 57 | 124 | 87382 |

### What A's page costs: the webview renderer with A open vs after A closed (A shown, after GC)

| size | env | run | RSS with A MB | RSS 3 s / 8 s after close MB | JS heap with/without A MB | Blink heap with/without A MB | DOM nodes with/without A |
|---|---|---|---|---|---|---|---|
| 500 | current | 1 | 286 | 232 / 227 | 32 / 18 | 58 / 32 | 28397 / 15656 |
| 500 | current | 2 | 282 | 225 / 220 | 32 / 18 | 58 / 32 | 28397 / 15656 |
| 500 | current | 3 | 282 | 227 / 223 | 32 / 18 | 58 / 32 | 28397 / 15656 |
| 500 | import | 1 | 322 | 232 / 227 | 40 / 18 | 60 / 31 | 31313 / 15656 |
| 500 | import | 2 | 320 | 236 / 232 | 37 / 18 | 61 / 32 | 31313 / 15656 |
| 500 | import | 3 | 318 | 231 / 226 | 40 / 18 | 60 / 31 | 31313 / 15656 |
| 500 | import | 1 long | 399 | 243 / 239 | 66 / 18 | 61 / 31 | 31313 / 15656 |
| 2000 | current | 1 | 501 | 237 / 232 | 56 / 18 | 155 / 34 | 87381 / 15656 |
| 2000 | current | 2 | 491 | 243 / 237 | 50 / 18 | 135 / 34 | 87381 / 15656 |
| 2000 | current | 3 | 497 | 233 / 228 | 52 / 18 | 155 / 34 | 87381 / 15656 |
| 2000 | import | 1 | 476 | 238 / 234 | 58 / 18 | 143 / 32 | 76523 / 15656 |
| 2000 | import | 2 | 484 | 243 / 237 | 57 / 18 | 142 / 32 | 76523 / 15656 |
| 2000 | import | 3 | 511 | 238 / 233 | 58 / 18 | 143 / 32 | 76523 / 15656 |
| 2000 | import | 1 long | 555 | 245 / 241 | 80 / 18 | 142 / 31 | 76523 / 15656 |

### Long runs (condition iii, B idle, A hidden for the whole run): per minute

### 500 nodes, peer 420 s, 2099 edits

| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 102 | 273/338/394 | 400/486/524 | 300/394 | 60, 1000/1270 | 0 | 16.7/50/383.3 | 27.2 | 5.49 (66) |
| 2 | 97 | 284/358/446 | 414/566/665 | 300/446 | 60, 1000/1246 | 0 | 16.7/66.6/449.9 | 27.8 | 6.21 (74) |
| 3 | 94 | 304/385/465 | 430/586/716 | 306/466 | 60, 1019/1384 | 0 | 16.7/50/466.6 | 28.3 | 5.84 (70) |
| 4 | 92 | 298/429/477 | 432/579/649 | 301/478 | 60, 1000/1297 | 0 | 16.7/50/483.3 | 28.2 | 6.35 (76) |
| 5 | 102 | 270/333/416 | 395/513/576 | 300/416 | 60, 1001/1259 | 0 | 16.7/33.4/399.9 | 26.8 | 5.26 (63) |
| 6 | 80 | 344/506/543 | 501/681/778 | 383/543 | 60, 987/1493 | 0 | 16.7/66.7/533.4 | 30.2 | 7.34 (88) |
| 7 | 79 | 362/453/488 | 524/710/772 | 395/488 | 60, 959/1463 | 0 | 16.7/66.7/466.7 | 30.7 | 6.49 (78) |

### 2000 nodes, peer 421 s, 2102 edits

| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 20 | 1530/1821/1917 | 1637/1866/2140 | 1532/1918 | 45, 959/2656 | 0 | 16.7/16.8/1899.9 | 37.2 | 6.46 (77) |
| 2 | 21 | 1362/1676/1939 | 1469/1766/2164 | 1349/1939 | 51, 1000/2723 | 0 | 16.7/16.8/1933.2 | 35.5 | 6.60 (79) |
| 3 | 21 | 1467/1589/1604 | 1589/1684/1712 | 1467/1605 | 52, 1000/2410 | 0 | 16.7/16.8/1583.2 | 36.3 | 6.50 (78) |
| 4 | 20 | 1434/1609/1612 | 1512/1703/1758 | 1434/1612 | 52, 1000/2504 | 0 | 16.7/16.8/1600 | 34.6 | 6.30 (76) |
| 5 | 19 | 1605/2079/2079 | 1722/2189/2189 | 1582/2079 | 46, 906/2900 | 0 | 16.7/16.8/2066.5 | 36.4 | 7.26 (87) |
| 6 | 19 | 1601/1798/1798 | 1710/1968/1968 | 1496/1798 | 47, 1000/2492 | 0 | 16.7/16.8/1783.1 | 36.1 | 6.57 (79) |
| 7 | 19 | 1670/1844/1844 | 1799/2025/2025 | 1663/1844 | 46, 1000/2619 | 0 | 16.7/16.8/1833.4 | 37.4 | 7.26 (87) |


## Appendix B: per-window tables, session 2 (long runs; "HIDDEN" = BrowserWindow.hide(), which did not hide the page, see caveats)

windows: 4, failed: 0

### Setup

| size | env | run | open A ms | open B ms | A, B pid | workbench pid | A hidden: iframe style |
|---|---|---|---|---|---|---|---|
| 500 | import | 1 long | 1487 | 1073 | 2682, 2682 | 2506 | display=inline visibility=hidden w=922 |
| 2000 | import | 1 long | 3111 | 1201 | 3017, 3017 | 2841 | display=inline visibility=hidden w=922 |
| 500 | import | 1 long | 1361 | 1057 | 3351, 3351 | 3175 | display=inline visibility=hidden w=922 |
| 2000 | import | 1 long | 2706 | 1212 | 3681, 3681 | 3505 | display=inline visibility=hidden w=922 |

### Item 3: messages the core posted to hidden A vs what A took and processed (peer phase)

| size | env | run | long | peer edits | core: sent / owed | page: message events | page: received (receipts) | imports | model == document after stop | rendered label | doc token | on show: imports, label after ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 500 | import | 1 | y | 2108 | 2108 / 0 | 2108 | 2108 {'update': 2108} | 723 | True | PEER-2108 | 2108 | 0, 354 (import ms []) |
| 500 | import | 1 | y | 2102 | 2102 / 0 | 2102 | 2102 {'update': 2102} | 697 | True | PEER-2102 | 2102 | 0, 343 (import ms []) |
| 2000 | import | 1 | y | 2112 | 2112 / 0 | 2112 | 2112 {'update': 2112} | 169 | True | PEER-2112 | 2112 | 0, 719 (import ms []) |
| 2000 | import | 1 | y | 2103 | 2103 / 0 | 2103 | 2103 {'update': 2103} | 171 | True | PEER-2103 | 2103 | 0, 688 (import ms []) |

### CPU of the shared webview renderer and the extension host over the peer phase

Electron `percentCPUUsage` since the call right before the peer started (Electron divides by the 12 logical cores).

| size | env | run | webview renderer % | x12 = % of one core | extension host % | workbench renderer % |
|---|---|---|---|---|---|---|

### Memory of the shared webview renderer (A and B in it)

| size | env | run | RSS at start MB | RSS end of peer MB | peak MB | JS heap end before GC MB | JS heap after GC MB | Blink (embedder) after GC MB | DOM nodes |
|---|---|---|---|---|---|---|---|---|---|

### What A's page costs: the webview renderer with A open vs after A closed (A shown, after GC)

| size | env | run | RSS with A MB | RSS 3 s / 8 s after close MB | JS heap with/without A MB | Blink heap with/without A MB | DOM nodes with/without A |
|---|---|---|---|---|---|---|---|
| 500 | import | 1 long | 421 | 249 / 243 | 81 / 18 | 61 / 31 | 31313 / 15656 |
| 500 | import | 1 long | 406 | 247 / 243 | 67 / 18 | 61 / 31 | 31313 / 15656 |
| 2000 | import | 1 long | 583 | 252 / 248 | 84 / 18 | 142 / 31 | 76523 / 15656 |
| 2000 | import | 1 long | 557 | 249 / 246 | 85 / 18 | 145 / 34 | 76523 / 15656 |

### Long runs (condition iii, B idle, A hidden for the whole run): per minute

### 500 nodes, window HIDDEN, peer 422 s, 2108 edits, started 2026-12-15T10:57:55.689Z

window hidden: {'top': 'visible', 'a': 'visible', 'visible': False}

| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) | visibility A/top | JS heap after GC MB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 103 | 274/320/348 | 388/488/528 | 300/388 | 61, 1002/1210 | 0 | 16.7/33.3/333.4 | 27.1 | 5.30 (64) | visible/visible | 49.9 |
| 2 | 104 | 263/319/367 | 382/488/736 | 300/374 | 60, 1010/1232 | 0 | 16.7/216.6/350 | 26.7 | 5.36 (64) | visible/visible | 55.7 |
| 3 | 102 | 270/341/382 | 390/504/745 | 300/394 | 60, 1000/1269 | 0 | 16.7/216.6/383.4 | 27.2 | 5.48 (66) | visible/visible | 58.7 |
| 4 | 102 | 274/314/361 | 395/509/758 | 300/379 | 60, 1003/1282 | 0 | 16.7/50/350 | 27.1 | 5.30 (64) | visible/visible | 60.3 |
| 5 | 101 | 267/363/463 | 412/504/602 | 300/463 | 60, 1012/1277 | 0 | 16.7/99.9/466.7 | 27.4 | 5.12 (61) | visible/visible | 71.5 |
| 6 | 103 | 264/317/370 | 381/478/772 | 300/378 | 60, 1000/1262 | 0 | 16.7/216.6/383.3 | 27.0 | 5.51 (66) | visible/visible | 73.6 |
| 7 | 104 | 267/325/363 | 369/471/760 | 300/373 | 60, 1025/1321 | 0 | 16.7/216.7/350 | 27.2 | 5.80 (70) | visible/visible | 90.4 |

### 2000 nodes, window HIDDEN, peer 423 s, 2112 edits, started 2026-12-15T11:05:17.903Z

window hidden: {'top': 'visible', 'a': 'visible', 'visible': False}

| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) | visibility A/top | JS heap after GC MB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 25 | 1210/1319/1333 | 1317/1476/1535 | 1210/1333 | 55, 1000/2147 | 0 | 16.7/16.8/1316.6 | 35.2 | 6.43 (77) | visible/visible | 95.8 |
| 2 | 25 | 1211/1402/1440 | 1350/1587/2048 | 1210/1442 | 53, 1000/2192 | 0 | 16.7/16.8/1416.6 | 36.0 | 7.09 (85) | visible/visible | 72.9 |
| 3 | 25 | 1184/1415/1438 | 1323/1488/1572 | 1175/1438 | 55, 1000/2396 | 0 | 16.7/16.8/1416.6 | 35.3 | 6.88 (83) | visible/visible | 75.2 |
| 4 | 22 | 1327/1634/1669 | 1470/1771/1854 | 1334/1669 | 51, 1000/2212 | 0 | 16.7/16.8/1649.9 | 35.2 | 6.16 (74) | visible/visible | 84.2 |
| 5 | 21 | 1441/1643/1758 | 1562/1858/2023 | 1441/1758 | 45, 1046/2352 | 0 | 16.7/16.8/1749.9 | 36.3 | 6.59 (79) | visible/visible | 89.3 |
| 6 | 24 | 1229/1454/1480 | 1305/1627/1645 | 1230/1480 | 52, 1022/2224 | 0 | 16.7/16.8/1466.6 | 35.6 | 6.86 (82) | visible/visible | 92.2 |
| 7 | 25 | 1193/1350/1434 | 1337/1511/1533 | 1185/1434 | 54, 1000/2305 | 0 | 16.7/16.8/1433.3 | 35.7 | 7.35 (88) | visible/visible | 94.2 |

### 500 nodes, window shown, peer 421 s, 2102 edits, started 2026-12-15T11:12:46.767Z

| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) | visibility A/top | JS heap after GC MB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 103 | 274/317/377 | 397/497/574 | 300/377 | 60, 1023/1255 | 0 | 16.7/33.5/383.3 | 27.3 | 5.48 (66) | visible/visible | 49.3 |
| 2 | 101 | 272/327/393 | 395/503/667 | 300/393 | 60, 1001/1315 | 0 | 16.7/50/383.3 | 27.2 | 5.46 (66) | visible/visible | 52.5 |
| 3 | 100 | 278/348/385 | 400/518/681 | 300/386 | 60, 1000/1280 | 0 | 16.7/50/383.4 | 27.4 | 5.68 (68) | visible/visible | 58 |
| 4 | 96 | 291/383/549 | 410/569/759 | 300/549 | 60, 1000/1322 | 0 | 16.7/66.6/533.3 | 28.1 | 5.47 (66) | visible/visible | 68.6 |
| 5 | 96 | 289/371/396 | 423/568/821 | 300/410 | 60, 1034/1303 | 0 | 16.7/66.7/383.4 | 28.3 | 5.15 (62) | visible/visible | 70.7 |
| 6 | 99 | 276/353/444 | 402/547/782 | 300/444 | 60, 1001/1296 | 0 | 16.7/50/449.9 | 27.5 | 5.02 (60) | visible/visible | 73.8 |
| 7 | 100 | 281/337/378 | 407/524/837 | 300/383 | 60, 1003/1282 | 0 | 16.7/233.3/366.6 | 27.9 | 5.34 (64) | visible/visible | 76.3 |

### 2000 nodes, window shown, peer 421 s, 2103 edits, started 2026-12-15T11:20:06.960Z

| minute | imports | duration p50/p95/max ms | latency p50/p95/max ms | gap p50/max ms | A 1 s interval: ticks, gap p50/max ms | A rAF frames | B frames p50/p95/max ms | B stuck s | webview renderer % (x12) | visibility A/top | JS heap after GC MB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 26 | 1165/1378/1390 | 1269/1452/1609 | 1166/1390 | 56, 1000/2180 | 0 | 16.7/16.8/1366.6 | 35.8 | 6.75 (81) | visible/visible | 66.6 |
| 2 | 24 | 1190/1353/1368 | 1319/1488/1564 | 1190/1368 | 55, 1000/2175 | 0 | 16.7/16.8/1350 | 34.7 | 5.84 (70) | visible/visible | 103.8 |
| 3 | 25 | 1205/1304/1415 | 1384/1585/1909 | 1205/1417 | 55, 1024/2166 | 0 | 16.7/16.8/1400 | 35.5 | 6.43 (77) | visible/visible | 75.9 |
| 4 | 24 | 1222/1429/1533 | 1345/1533/1626 | 1232/1533 | 51, 1000/2355 | 0 | 16.7/16.8/1516.6 | 35.5 | 6.48 (78) | visible/visible | 84.4 |
| 5 | 23 | 1293/1382/1455 | 1394/1538/1546 | 1277/1455 | 49, 1000/2183 | 0 | 16.7/16.8/1450.1 | 35.1 | 6.02 (72) | visible/visible | 118.8 |
| 6 | 24 | 1204/1392/1539 | 1330/1689/2154 | 1207/1539 | 53, 1000/2510 | 0 | 16.7/16.8/1533.2 | 35.2 | 6.45 (77) | visible/visible | 119.9 |
| 7 | 24 | 1223/1410/1893 | 1338/1929/2061 | 1236/1893 | 50, 1047/2307 | 0 | 16.7/16.8/1883.4 | 35.7 | 6.79 (81) | visible/visible | 93.5 |

