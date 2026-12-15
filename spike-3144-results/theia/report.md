# Spike #3144, Theia: a hidden BPMN page that keeps importing

Issue: "[Spike] Keep a hidden BPMN page importing, or park it" (#3144), part of epic "One source of truth for a hidden BPMN page" (#3141), Miragon/bpmn-modeler.
Key: `theia`. All numbers below come from runs whose raw output is under
`/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-waspfish/bd409d41-8f5c-4334-91ad-1549116cdf43/scratchpad/spike-3144/theia/`
(`matrix/`, `matrix-extra/`, `throttle/`, `runs/`, `logs/`). Below, that folder is `$S`.

## Short answer

| Question | Answer |
|---|---|
| How does Theia hide a webview behind another tab? | Lumino adds `lm-mod-hidden` (HiddenMode.Display). Theia's `webview.css` overrides it: `.theia-webview.lm-mod-hidden { visibility: hidden; display: flex !important; }`. The iframe keeps its size (1231×694), the inner document reports `visibilityState: "visible"`, and timers and rAF run at full rate (61 rAF/s). |
| Does `SPIKE_HIDDEN_PAGE=import` make a hidden page import? | Yes, 15/15 runs in the tab conditions. Host posts are logged as `[keptHidden]`, and the page imports in 22 ms p50 (write to import end 32–37 ms p50). No other gate needed changing. |
| Are labels the same as on a page opened fresh? | Yes. Line breaks, tspan x/y and DI label bounds are identical to the reference in 27/27 completed matrix runs. Only sub-pixel text metric differences remain (≤0.26 px text length, ≤0.63 px bbox in tabs; one bottom-panel run reached 1.07/6.99 px at a different zoom). |
| Is the XML DI correct after a small edit? | Yes. 0 DI differences from the reference in 24/24 completed runs, with and without alignToOrigin. |
| Does alignToOrigin write wrong coordinates? | Not for a page hidden behind a tab: an edit while hidden gives the same DI as the reference (Start moved to 148,152; Spare 940). **In a collapsed bottom panel (an ancestor with `display:none`), an edit made while hidden hangs the page renderer in a microtask loop (6/6 runs, also without the env switch, so this is current behaviour).** Nothing is written, so no wrong coordinates reach disk, but the page stops answering. |
| Does a hidden, retained Theia webview receive and process every message? | Yes. A burst of 20 outside changes gives 20 host posts = 20 at the outer frame = 20 at the inner frame = 20 handled, in every run (6/6, tab and collapsed panel). The page's throttle merges them into 11–14 imports, and the last change is always drawn while hidden. |
| Lumino hidden modes that keep layout? | Lumino 2.7.5 (Theia 1.77.0) has `Display`, `Scale` and `ContentVisibility`. Theia sets none of them anywhere. Setting the main panel to Scale or ContentVisibility works (labels and DI correct, no hang). Setting the **bottom panel widget itself** to Scale removes the `display:none` and also removes the hang (3/3). |
| One more finding | Theia reports a page in a collapsed bottom panel as **visible** (`viewState.visible = !widget.isHidden` checks only the widget, not its ancestors). Our host therefore posts to it as `[shown]` with or without the env switch. In that state timers are throttled to about 1/s and rAF stops. |

## Setup

### Versions and machine

| Item | Value |
|---|---|
| App | apps/standalone, Theia dev build (`build:theia`), not the packaged AppImage |
| Theia | @theia/core 1.77.0; VS Code API level reported by the plugin host: 1.144.0 (`DEFAULT_SUPPORTED_API_VERSION`) |
| Electron / Chromium | Electron 44.12.0, Chrome 152.0.7977.169 (from the page user agent) |
| Lumino widgets | 2.7.5 |
| bpmn-js / diagram-js | 18.33.1 / 15.30.1 |
| Node (driver, build) | 22.24.0 |
| Machine | VM, `nproc` 12, 23 GB RAM, Ubuntu 26.04, kernel 7.0.0-48. Other workloads ran at the same time (another agent's VS Code smoke container during matrix round 1; load average about 0.8–2.1). |
| Display | Xvfb (`xvfb-run -a -s "-screen 0 1920x1200x24"`), Electron with its sandbox on (no `--no-sandbox`) |
| Source | `/tmp/spike-3144` at 043e2aa9 ("chore(spike): let SPIKE_HIDDEN_PAGE=import keep a hidden page importing") plus the uncommitted spike patches below, copied into a private build tree `$S/work` |

### Why in the VM and not the container

The task allowed either. I ran the dev build under Xvfb in this VM. The Theia container runs Electron as root with `--no-sandbox`, which this environment's rules forbid, and the in-VM loop was much faster to iterate on. In the VM, Electron keeps its sandbox through unprivileged user namespaces. No docker command was run, so `flock /tmp/spike-3144-docker.lock` was never needed.

### Build

```bash
# $S/work = copy of the tracked files of /tmp/spike-3144 (git ls-files) plus changed and untracked files
cd $S/work
corepack yarn install --immutable
corepack yarn build
corepack yarn workspace @miragon/bpmn-modeler-standalone-extension build
corepack yarn workspace @miragon/bpmn-modeler-standalone package-plugin
corepack yarn workspace @miragon/bpmn-modeler-standalone bundle
corepack yarn workspace @miragon/bpmn-modeler-standalone build:theia
# later rebuilds: $S/scripts/sync-rebuild.sh (copies changed files from /tmp/spike-3144, runs the steps above,
# saves the diff it built from to $S/logs/spike-diff-at-build.patch)
```

### Driver

The scripts are in `$S/scripts`.

- **`app.mjs`** spawns Electron directly: `electron theia-electron-main.js <workspace> --remote-debugging-port=<random>`. It uses a temporary HOME. `alignToOrigin` is set in `$HOME/.miragon-bpmn-modeler/settings.json`. The driver connects Playwright over CDP and kills only its own process tree.
- **`run.mjs <outDir> --import|--owe [--align] [--mode scale|cv] [--bottom [--bottomMode scale]] [--burst] [--hiddenEdit]`** runs these steps:
  1. Opens `hidden.bpmn` (H, version v0) and then `other.bpmn` (O) in the same dock area, so H is hidden behind O. With `--bottom`, H is first moved to the bottom panel, and after O opens the bottom panel is collapsed.
  2. Probes the widget's computed styles, the hidden ancestry, the iframe size, the inner frame's size and visibilityState, and timers and rAF.
  3. Writes v1, the outside change. v1 has:
     - long names on Start, Task_A, the "yes" flow, End, a new labelled Evt_New and a new Task_New;
     - End's label DI removed;
     - Start moved to (-252,-18).
  4. Waits for Task_New in the hidden DOM and reads the labels while hidden: model label bounds, tspan text, x/y, `getComputedTextLength`, text `getBBox`, and the active layer bbox.
  5. With `--hiddenEdit`, moves Spare by +10 x through `modeling.moveElements` while H is hidden, with a 15 s timeout. If the page hangs, the driver records the CPU use, a `1+1` ping and a `Debugger.pause` stack.
  6. Shows H, reads the labels, makes a small edit (Spare +10 x), waits for the save and reads the XML.
  7. Opens `ref.bpmn` (the same v1 file), reads the labels, makes the same edit and reads the XML.
  8. Compares 6 with 7: labels with a tolerance on font metrics, and every DI bound in the XML.
  9. With `--burst`, hides H again, makes 20 outside changes 200 ms apart (`PEER-1..20` in Task_B's name), and counts each hop: host posts (from `SPIKE_POST_LOG`), messages at the outer webview frame, messages at the inner frame, the page's received log and its imports. It then repeats the burst while H is shown.
- **`matrix.sh`** runs 9 conditions × 3 rounds, round-robin, one app at a time: `WATCHDOG_S=200 timeout 260 xvfb-run -a -s "-screen 0 1920x1200x24" node run.mjs <out> <flags>`. It ran from 11:04:22 to about 11:27.
- **`aggregate.mjs $S/matrix > $S/logs/aggregate.json`**: per-condition rows and p50/p95/max, nearest rank. A readable dump is in `$S/logs/aggregate-readable.txt`.
- **`throttle.mjs <out> [--bottom]`** and **`throttle-matrix.sh`**: three rounds, each running the tab-hidden app and the bottom-collapsed app side by side. At 2, 10, 30, 60, 120, 240 and 330 s after hiding, the script measures:
  - five chained 50 ms timers;
  - one outside change, from write to import end;
  - ten changes 200 ms apart, from the last write to the import end of the last change.
- **Condition J** (`matrix-extra/`): `node run.mjs ... --owe --align --bottom --bottomMode scale --hiddenEdit`, 3 runs.

Latency notes:
- "write to imported" is `Date.now()` at `writeFileSync` subtracted from the page's own `end` stamp of the import (`__spike3144.imports`). That clock is the same wall clock in the same VM.
- "show to drawn (poll)" is polled every 20 ms and includes the poll granularity.

## Measurement 2: how Theia hides the widget, and labels while hidden

### How the widget is hidden (computed styles through CDP)

The values come from `widgetStateInMain` in the main window and `measureLabelsInFrame` in the inner frame, read while H was hidden.

| Hide path | Widget node (computed) | Hidden ancestor | iframe rect / client | Inner frame | Timers 10×50 ms (p50 / p95 / max, n) | rAF/s |
|---|---|---|---|---|---|---|
| Tab behind another tab (Theia default) | class `lm-mod-hidden`, `display:flex`, `visibility:hidden` | none | 1231×694 / 1231×694 | `visible`, inner 1231×694, container 827×694 | 501 / 9896 / 9896 ms (n=12: A, B, C, D)¹ | 61 (2 probes counted 120)¹ |
| Collapsed bottom panel | `display:flex`, `visibility:visible` | `#theia-bottom-content-panel.lm-mod-hidden`: `display:none` | 0×0 / 0×0 | `visible`, stale inner 1231×230, container 0×0, active layer bbox 0 | 9456 / 9951 / 9951 ms (n=9: E, F, G) | 0 |
| Main panel `hiddenMode = Scale` (H) | `transform: matrix(0,0,0,0,0,0)` | none | 0×0 rect / client 1231×694 | `visible`, container 827×694, bbox correct | 502 / 502 / 502 ms (n=3) | 0 |
| Main panel `hiddenMode = ContentVisibility` (I) | `content-visibility:hidden` | none | 1231×694 / 1231×694 | `visible`, container 827×694, bbox correct | 502 / 9970 / 9970 ms (n=3)¹ | 0 |
| Bottom panel widget `hiddenMode = Scale`, collapsed (J) | `display:flex` | bottom panel: `display:block`, `transform: matrix(0,…)` | 0×0 rect / client 1231×230 | container 827×230, bbox correct | not probed | not probed |
| Visible other tab (O), for comparison | `display:flex`, `visibility:visible` | none | full | `visible` | 501 / 502 / 503 ms (n=27) | 61 |

¹ In 4 of the 15 probes of a `visibility:hidden` or `content-visibility:hidden` frame (A run2, C run1, D run2, I run1), the ten 50 ms timers took 9.1–10.0 s, about 1 per second. In the same probes rAF counted 120, because the 1 s window was itself a late timer. The other 11 probes and all 21 later probes in `throttle.mjs` (tab, 2 s to 330 s after hiding) ran at full rate. I did not establish the cause. My hypothesis, not verified, is Chromium's throttling of hidden cross-origin frames: the webview iframe is a cross-origin OOPIF on `<uuid>.webview.localhost`, and that throttling sometimes applies right after the frame is hidden.

Source evidence:
- `@theia/plugin-ext/src/main/browser/style/webview.css` lines 17–20 hold the override quoted above. This is why a tab-hidden webview keeps its layout.
- `@theia/plugin-ext/lib/main/browser/webviews-main.js:213` sets `visible: !widget.isHidden`. That is the widget's own flag, so a collapsed bottom panel still reports the page as visible. Our host logs every post to such a page as `[shown]`, with or without the env switch (E, F, G in the table below).
- Lumino 2.7.5, `Widget._toggleHidden`: Display adds `lm-mod-hidden`; Scale sets `transform: scale(0)` and `aria-hidden`; ContentVisibility sets `content-visibility:hidden` and `z-index:-1`. In `DockLayout`, Scale is applied only to tab bars with more than one title; a single tab keeps Display (lines 9883–9886 and 10023–10030 of `dist/index.js`).
- A grep of `@theia/core/lib` for `hiddenMode` finds no hit. `ApplicationShell.createMainPanel` creates the main `TheiaDockPanel` without `hiddenMode`.

### Labels and DI against a fresh reference (3 runs per condition)

Columns:
- **"Hidden lines = shown lines"**: line texts and tspan x/y measured while hidden equal those after show. These are expected to differ where an edit or align ran in between or nothing was imported.
- **"Shown vs ref layout"**: label bounds, line texts and tspan x/y after show and edit, against the reference after the same edit.
- **"max text len / bbox Δ"**: font metric differences, reported separately because they are not layout.
- **"DI diffs"**: every `dc:Bounds` and waypoint in the XML after the small edit, against the reference XML after the same edit.

| Condition | Flags | Ran OK | Imported while hidden | Hidden lines = shown lines | Shown vs ref layout diffs | max text len / bbox Δ (px) | DI diffs | Start DI after edit (hidden / ref) | Spare x (hidden / ref) |
|---|---|---|---|---|---|---|---|---|---|
| A tab, env on | `--import --burst` | 3/3 | 3/3 | yes (0 diffs) | 0, 0, 0 | 0.16 / 0.63 | 0, 0, 0 | -252,-18 / -252,-18 | 540 / 540 |
| B tab, env off | `--owe --burst` | 3/3 | 0/3 (owed) | 6 diffs: the hidden page still showed v0, as expected | 0, 0, 0 | 0.16 / 0.63 | 0, 0, 0 | -252,-18 / -252,-18 | 540 / 540 |
| C tab, env on, align | `--import --align` | 3/3 | 3/3 | yes | 0, 0, 0 | 0.16 / 0.63 | 0, 0, 0 | 148,152 / 148,152 | 940 / 940 |
| D tab, env on, align, edit while hidden | `--import --align --hiddenEdit` | 3/3 | 3/3 | 8 diffs: only positions shifted by align after the hidden edit; line texts identical | 0, 0, 0 | 0.16 / 0.63 | 0, 0, 0 | 148,152 / 148,152 | 940 / 940 |
| E collapsed bottom, env on, align | `--import --align --bottom --burst` | 3/3 | 3/3 | lines and x/y identical; while hidden, every `getComputedTextLength` and `getBBox` was 0 | 0, 0, 0 | 0.26 / 2.22 | 0, 0, 0 | 148,152 / 148,152 | 940 / 940 |
| F collapsed bottom, env **off**, align, edit while hidden | `--owe --align --bottom --hiddenEdit` | **0/3, page hung** | 3/3 (Theia reports "visible") | n/a | n/a | n/a | n/a (nothing saved) | n/a | n/a |
| G collapsed bottom, env on, no align, edit while hidden | `--import --bottom --hiddenEdit` | 3/3 | 3/3 | lines identical, metrics 0 while hidden | 0, 0, 0 | 0.26–1.07 / 2.22–6.99 | 0, 0, 0 | -252,-18 / -252,-18 | 540 / 540 |
| H main panel Scale, env on, align, edit while hidden | `--import --align --hiddenEdit --mode scale` | 3/3 | 3/3 | 8 (align shift, as D) | 0, 0, 0 | 0.16 / 0.63 | 0, 0, 0 | 148,152 / 148,152 | 940 / 940 |
| I main panel ContentVisibility, same | `--import --align --hiddenEdit --mode cv` | 3/3 | 3/3 | 8 (align shift, as D) | 0, 0, 0 | 0.16 / 0.63 | 0, 0, 0 | 148,152 / 148,152 | 940 / 940 |
| J bottom panel widget Scale, env off, align, edit while hidden | `--owe --align --bottom --bottomMode scale --hiddenEdit` | 3/3 | 3/3 | 8 (align shift) | 0, 0, 0 | not aggregated | 0, 0, 0 | 148,152 / 148,152 | not aggregated |

Reading the table:
- **Hidden behind a tab (Theia's default):** the page lays out as if shown. Labels, wrapping and DI written by a later edit match a page opened fresh. With alignToOrigin, the hidden page computes the same origin shift as the reference.
- **Collapsed bottom panel:**
  - Line breaks and tspan positions after a hidden import still matched the reference.
  - While hidden, every DOM text metric and the canvas bbox read 0.
  - An edit made after show wrote correct DI (E, G).
  - An edit made while hidden with alignToOrigin on never completes (F).

### The alignToOrigin hang (F; also seen before the matrix in 5 trial runs, one of them with the env off)

| Run | `evaluate` of the hidden edit | Renderer | Stack at `Debugger.pause` (innermost first, minified) |
|---|---|---|---|
| F run1 | no return within 15 s | does not answer `1+1` | `Vf.execute` × 3 < `align` < `alignElementsToOrigin` < `afterSync` < `sendChanges` |
| F run2 | no return within 15 s | does not answer | `Vf.execute` × 2 < `align` < `alignElementsToOrigin` < `afterSync` < `sendChanges` |
| F run3 | no return within 15 s | does not answer | same |
| J pre-fix attempt (DockPanel-level `hiddenMode` only, which does not change the panel's own hiding) | no return, 3/3 | does not answer | `Vf.execute` < `align` < … < `sendChanges` |

Mechanism, read from the code and consistent with the stack:
- `surfaceDocument.afterSync` calls `BpmnModeler.alignElementsToOrigin`, which calls `@bpmn-io/align-to-origin` 0.7.0 `align()`. `align()` reads `canvas.viewbox().inner`, the `getBBox()` of the active layer.
- Under an ancestor with `display:none`, that bbox is 0,0,0,0. align computes a non-zero delta, executes a move, and the move schedules a sync through `queueMicrotask` (`OutboundSync.schedule`). The sync's `afterSync` aligns again and sees bbox 0 again. The loop never yields to a task, so the renderer stops.
- An import does not trigger `afterSync`, so a hidden import alone is safe (E).
- Without alignToOrigin, a hidden edit is safe (G).
- In the tab-hidden, Scale and ContentVisibility cases, the bbox is real, align converges and DI is correct (D, H, I, J).

Product relevance: F ran **without** `SPIKE_HIDDEN_PAGE`. Because Theia reports the collapsed panel as visible, today's code already keeps that page live. The trigger is a command executed in the page while its panel is collapsed. The driver used a programmatic `modeling.moveElements`. I did not find or test a user path that runs a command in a page inside a collapsed panel.

## Measurement 3: does a hidden, retained Theia webview take every message?

A burst is 20 outside writes 200 ms apart. Counts per run:

| Condition | Run | Host BpmnFileQuery posted (`delivered`) | Outer frame received | Inner frame received | Page `received` (`update`) | Imports | Last token drawn while hidden | Last token after show | Page → host while hidden |
|---|---|---|---|---|---|---|---|---|---|
| A tab, env on | 1 | 20 | 20 | 20 | 20 | 14 | PEER-20 | PEER-20 | 71 `do-update-state`, 1 `UpdateLintResultsCommand` |
| A | 2 | 20 | 20 | 20 | 20 | 11 | PEER-20 | PEER-20 | 49, 1 |
| A | 3 | 20 | 20 | 20 | 20 | 14 | PEER-20 | PEER-20 | 71, 1 |
| E collapsed bottom, env on | 1 | 20 | 20 | 20 | 20 | 11 | PEER-20 | PEER-20 | 45, 1 |
| E | 2 | 20 | 20 | 20 | 20 | 11 | PEER-20 | PEER-20 | 45, 1 |
| E | 3 | 20 | 20 | 20 | 20 | 11 | PEER-20 | PEER-20 | 45, 1 |
| B tab, env off | 1–3 | 0 (owed) | 0 | 0 | 0 | 0 | `Ship` (v0) | PEER-20 | none |

Shown bursts for comparison: 20 received each time, with 14 imports (A runs 1 and 3, B, E) or 11 imports (A run2). Every run ended at SHOWN-20.

No message was lost at any hop: 120/120 posted = 120/120 handled in the hidden bursts. The gap between "received" and "imports" is the page's own throttle merging changes; the last change always landed. `do-update-state` is Theia's webview state persistence (`setState`), which the hidden page keeps posting.

## Timings (p50 / p95 / max, nearest rank, ms)

From the matrix, one value per run unless n says otherwise:

| Metric | A tab | B tab owe | C tab align | D tab align edit | E bottom | G bottom | H Scale | I CV |
|---|---|---|---|---|---|---|---|---|
| One outside write → import end, hidden | 32 / 35 / 35 | n/a | 37 / 41 / 41 | 34 / 49 / 49 | 29 / 36 / 36 | 32 / 40 / 40 | 36 / 50 / 50 | 34 / 37 / 37 |
| Import duration, hidden | 22 / 24 / 24 | n/a | 26 / 31 / 31 | 24 / 34 / 34 | 19 / 26 / 26 | 22 / 22 / 22 | 25 / 31 / 31 | 23 / 24 / 24 |
| Show → import end (owed page) | n/a | 70 / 74 / 74 | n/a | n/a | n/a | n/a | n/a | n/a |
| Show → new content drawn (poll 20 ms) | 35 / 42 / 42 | 72 / 78 / 78 | 47 / 50 / 50 | 49 / 57 / 57 | 22 / 23 / 23 | 30 / 30 / 30 | 31 / 38 / 38 | 48 / 49 / 49 |
| Burst import duration, hidden (per import) | 16 / 20 / 21 (n=39) | n/a | n/a | n/a | 13 / 16 / 20 (n=33) | n/a | n/a | n/a |
| Burst import duration, shown (per import) | 14 / 21 / 29 (n=39) | 16 / 21 / 23 (n=42) | n/a | n/a | 16 / 25 / 34 (n=42) | n/a | n/a | n/a |
| Burst: last write → last import end, hidden | 321, 327, 936 | n/a | n/a | n/a | 928, 1005, 1022 | n/a | n/a | n/a |
| Burst: last write → last import end, shown | 305, 327, 848 | 316, 331, 341 | n/a | n/a | 312, 335, 363 | n/a | n/a | n/a |

Over time, from `throttle.mjs`. Each mark lists the three runs:

| Seconds after hiding | Tab: 5×50 ms timers | Tab: one write → imported | Tab: burst of 10, last write → imported (imports) | Bottom collapsed: 5×50 ms timers | Bottom: one write → imported | Bottom: burst last write → imported (imports) |
|---|---|---|---|---|---|---|
| 2 | 251, 251, 251 | 38, 29, 33 | 91, 106, 85 (6) | 4944, 4546, 4898 | 39, 26, 32 | 1170, 1178, 1169 (5) |
| 10 | 251, 251, 251 | 21, 23, 23 | 78, 84, 76 (6) | 4946, 4548, 4901 | 18, 18, 18 | 1179, 180, 186 (5) |
| 30 | 251, 251, 251 | 34, 30, 30 | 96, 92, 77 (6) | 4946, 4548, 4902 | 23, 23, 25 | 1181, 1177, 1172 (5) |
| 60 | 251, 251, 251 | 21, 27, 20 | 78, 86, 70 (6) | 4942, 4546, 4900 | 24, 19, 18 | 176, 1174, 1176 (5) |
| 120 | 251, 251, 251 | 19, 22, 21 | 381, 382, 377 (7) | 4946, 4544, 4897 | 18, 18, 17 | 180, 1177, 1177 (5) |
| 240 | 251, 251, 251 | 23, 37, 19 | 75, 382, 385 (6–7) | 4947, 4544, 4897 | 16, 15, 17 | 1177, 1169, 1171 (5) |
| 330 | 251, 251, 251 | 19, 18, 20 | 380, 371, 371 (7) | 4943, 4544, 4898 | 17, 16, 17 | 1167, 1166, 1166 (5) |
| **all, p50 / p95 / max (n=21)** | 251 / 251 / 251 | 23 / 37 / 38 | 92 / 382 / 385 | 4898 / 4946 / 4947 | 18 / 32 / 39 | 1171 / 1179 / 1181 |

Reading the timings:
- In a tab-hidden page, nothing slows down over 5.5 minutes.
- In a collapsed bottom panel, each timer fires about once per second from the start. It does not get worse up to 330 s, and Chrome's per-minute intensive throttling did not appear; the inner document stays `visible`.
- A single change still imports in about 18 ms, because the import starts on the message.
- The trailing import of a burst waits for a throttled timer, about 1.17 s after the last write in 18/21 marks. It still lands.

## Spike patches (uncommitted, in `/tmp/spike-3144`; the lead commits)

| File | Change | Why |
|---|---|---|
| `libs/modeler-core/src/kernel/domain/pageVisibility.ts` | Already in 043e2aa9: `postsNow()` returns true when `SPIKE_HIDDEN_PAGE=import`. **Not extended.** | The switch reaches Theia's plugin host: Theia strips only `HOSTED_PLUGIN*` env keys. No other gate blocked a hidden import, as the `[keptHidden]` posts and imports in A, C, D, H and I show. |
| `apps/vscode-plugin/src/shared/adapter/out/VsCodeEditorHandle.ts` | `spikeLogPost()`: when `SPIKE_POST_LOG=<file>` is set, writes one JSON line per post to a page (`at`, `file`, `type`, `documentRevision`, page visibility, step `attempt`/`delivered`/`refused`). Adds an `appendFileSync` import. | Host-side message counts for Measurement 3. A no-op without the env. |
| `apps/bpmn-webview/src/composition/bootstrap.ts` | `globalThis.__spike3144Surface = getSurface` | The driver reads label bounds and makes the small edit through the live surface. |
| `libs/standalone-extension/src/adapter/in/spike-shell-handle.ts` (new) | `SpikeShellHandle`, a `FrontendApplicationContribution` that sets `window.__spikeShell` to Theia's `ApplicationShell` in `onStart`. | The driver moves the widget to the bottom panel, collapses it and sets `hiddenMode`. |
| `libs/standalone-extension/src/frontend-module.ts` | Binds `SpikeShellHandle` and registers it as a `FrontendApplicationContribution`. | Same. |

These patches also rely on the other agent's uncommitted page globals (`__spike3144Received` in `documentSession.ts`, `__spike3144.imports` in `webviewDocumentSync.ts`, `__spike3144Renders` in `BpmnModelerService.ts`). I did not change them. A combined diff of my patches is in `$S/spike-patches.diff`.

## What could be done in Theia (not implemented, for the decision)

- **Behind a tab:** nothing is needed for layout. Theia's CSS already keeps the webview laid out (`visibility:hidden`), and importing while hidden gives the same labels and DI as a fresh open. Our host's `pageVisibility` is what parks the page today.
- **Collapsed bottom or side panel:** the hang comes from an ancestor with `display:none`. Two levers were measured to work:
  - Set the bottom panel widget's own `hiddenMode` to `Scale`. The DockPanel subclass overrides `hiddenMode` to mean "mode for its tabs", so the spike called `Widget`'s setter on the panel. Result (J, 3/3): layout kept, real bbox, align correct, no hang.
  - Or make alignToOrigin skip work when the canvas bbox is empty, which breaks the loop. I did not test this; it is a code change, not a measurement.
- **Visibility report:** Theia's own `visible` flag does not cover a collapsed ancestor. Code that wants "is this page laid out" cannot trust the Theia view state.
- `Scale` and `ContentVisibility` on the main panel stop rAF in the hidden page (0/s) but keep timers at full rate. That is enough for imports, which do not depend on rAF.
