# Spike #3144, round 2: a slower import cadence for a hidden BPMN page, measured at 500, 1000 and 2000 nodes

Follow-up to [#3144 [Spike] Keep a hidden BPMN page importing, or park it](https://github.com/Miragon/bpmn-modeler/issues/3144).
The maintainer chose option A (a hidden page keeps importing) with a slower cadence while hidden. The condition
was that the cadence is measured at 2000 nodes first. Round 1's review asked for four things:

1. The longest single freeze and how often freezes come, not only stuck seconds.
2. Per-post cost separated from per-import cost.
3. A warm boot proxy for option B.
4. Load kept low and recorded, with outliers repeated.

Throwaway code on branch `spike/3144-hidden-page` in `/tmp/spike-3144`, committed with these results under
`spike-3144-results/cadence/`. Not pushed.

## Recommendation

**Under the acceptance rule, A with a cadence is acceptable at 2000 nodes, with the wider cadence (4 s, 6×), not
with 2 s, 4×.** If the maintainer counts a single freeze over about 1 s as too long, park diagrams whose import takes
longer than about 1 s, which is about 1600 nodes or 0.9 MB for this fixture.

| Rule at 2000 nodes | (iv) cadence 2 s / 4× | (v) cadence 4 s / 6× |
|---|---|---|
| Visible tab stuck ≤ ~15 s/min | **14.2–15.5 s/min** (quiet windows), 13.9–15.5 (all 7 windows). 1 of 3 quiet windows (15.5) and 1 of 7 overall are above 15. **No margin.** | **10.0–10.9 s/min** (4 quiet windows), 10.0–12.0 (all 7). **Passes with ~4 s of margin.** |
| Responsive between freezes | Yes. The visible tab runs at 60 fps (p99 frame 17 ms) for **4.5–4.7 s** (median) between freeze bursts. | Yes. 60 fps (p99 17 ms) for **6.7–7.1 s** (median) between freeze bursts. |
| Freezes > 1 s per minute | 9.9–11.0 | 7.0–7.8 |
| Longest single freeze | 1.3–1.8 s (quiet), up to 2.1 s (all) | 1.28–1.32 s (quiet), up to 2.2 s under load 15–23 |

**A single freeze is one import long. The cadence changes how often freezes come, not how long they last.**
Measured over every hidden import at every size and cadence (1029 imports in quiet windows), the visible tab's
longest frame during an import is the import's length minus 12–16 ms (median). Imports at the three sizes:

- 500 nodes: about 0.29 s
- 1000 nodes: about 0.6 s
- 2000 nodes: about 1.22 s, up to 1.9 s

That is about 1.05 ms per KB of this fixture, or 0.6 ms per node, and it is linear in size. At 2000 nodes almost
every import (57 of 60 under the cadences in quiet windows) is also followed, about 340 ms later, by a second stall of about 0.2 s (up
to 0.33 s). That stall is per import, not per post (see below). So under (v) a user scrolling or typing in
another BPMN tab at 2000 nodes meets one freeze of about 1.2–1.3 s, plus a 0.2 s hitch, every 7–8 s, as long as a
co-writer types in the hidden diagram. Under the status quo (owed posts) they meet none.

Why I recommend (v) and not (iv): (iv) sits on the limit. Its stuck time is set by the factor, not by the
diagram's size: a factor-bound window `k × d` makes the hidden page import `1/(1+k)` of the time. That is 20 % for
k = 4 and 14 % for k = 6, plus the 0.2 s tail. Measured: (iv) 13.5–14.6 s/min at 1000 nodes and 14.2–15.5 at 2000;
(v) 9.0–10.5 and 10.0–12.0. A wider factor buys margin at every size, at a cost in staleness:

- The hidden page lags up to 8.8 s (44 edits) behind at 2000 nodes and is current within 1.5–10.2 s after the
  stream stops (A table).
- A show then costs at most the in-flight import plus one import: up to 2.2 s at 2000 nodes, against 1.3–1.6 s
  for today's catch-up import.

If single freezes of 1.2–1.3 s (and up to 2.2 s under load) are too long for the maintainer, park large diagrams.
The threshold follows from the import duration, because the cadence cannot shorten a freeze:

| Longest acceptable single freeze | Park above (derived from measured imports: 0.29 s / 281 KB, 0.59 s / 568 KB, 1.23 s / 1.14 MB) |
|---|---|
| 0.5 s | ~850 nodes, ~480 KB |
| 1.0 s | **~1600 nodes, ~0.9 MB** |
| 1.5 s | ~2400 nodes, ~1.4 MB (2000 nodes stays imported, with freezes up to 1.9 s seen in quiet windows) |

The threshold is better keyed to the page's own last import duration than to node count or bytes. The page knows
its import duration, and real diagrams differ from this generated fixture (labels, DI, extension elements).
Park when the last import took more than 1 s. That is a suggestion; it was not built or measured. Option B's boot
for such a page is measured below by proxy: about the same as today's catch-up import, plus 0.21–0.28 s.

## Short answers to the review's four asks

| Ask | Result |
|---|---|
| 1. Cadence at 2000 nodes: longest single freeze, freeze frequency, stuck s/min | (iv) 2 s/4×: 14.2–15.5 s/min, 9.9–11.0 freezes > 1 s/min, longest 1.3–1.8 s. (v) 4 s/6×: 10.0–10.9 s/min, 7.0–7.8 freezes > 1 s/min, longest 1.28–1.32 s. Plain import (iii): 35.3–36.1 s/min, 22–25 freezes > 1 s/min, longest 1.3–1.9 s. Quiet windows; all windows are in the tables. |
| 2. Per-post vs per-import cost | **Per post: nothing measurable on the visible tab.** Post-only (vi), where the hidden page takes all ~300 posts per minute and skips the import, left B at 60.0 fps with 0.0 s stuck and a longest frame of 17–33 ms, at both sizes. The posts cost the extension host 8–11 % of a core at 2000 nodes (today 3 %), the webview renderer 6–10 % (today 4–5 %), and 170–350 MB more renderer RSS (garbage until GC). **Round 1's unexplained +4 s/min at 2000 nodes is per import:** a ~0.2 s stall about 340 ms after each import ends (28/29 and 29/31 imports in quiet windows). |
| 3. Warm boot proxy (B's boot on show) | A second diagram opened in a window whose BPMN renderer already runs (one BPMN editor open), 6 trials per size: until its first import ends, **0.49–0.63 s at 500 nodes** (p50 0.55) and **1.37–1.55 s at 2000** (p50 1.46). Of that, 0.21–0.28 s passes before the import starts, and the import is 0.27–0.37 s or 1.11–1.27 s. Round 1's cold proxy (first editor in a fresh window, 1.3–2.1 s and 2.7–4.3 s) overstated it by 0.8–2.8 s. For comparison, today's catch-up import on show takes 0.35–0.71 s and 1.3–2.7 s. |
| 4. Load | Load was sampled every 30 s and recorded before each window, at the start and end of its measured phase, and after it (`logs/run*-load.log`, per-window table). The machine was shared with another job's test runs (vitest, Gradle), so the 1-min load reached 15–23 at times. Session 3 repeated every condition except the always-zero current one behind a load gate (it waits until the 1-min load is < 3). The aggregate tables use only the 43 of 78 windows whose load at the start and end of the measured phase was ≤ 4. Round 1's outlier (500/import/run 2) reproduces as load-driven: quiet 500-node plain-import windows have a longest frame of 333–383 ms, while one at load 8.9 had 917 ms. |

## Setup

- **Machine**: the same VM as round 1, 12 vCPUs (Common KVM processor), 23 GB RAM, Docker 29.10.1. Every container
  run held `flock /tmp/spike-3144-docker.lock`. Another job ran tests on the same VM (in
  `/home/dev/orca/workspaces/bpmn-modeler/waspfish`, outside the lock), which caused the load peaks.
- **Container**: the repository's smoke image `localhost/bpmn-modeler-vscode-smoke:cd3b3ad6d02f`
  (`node:22.23.4-bookworm-slim`, Xvfb 1920×1200), VS Code window 1280×800, a fresh profile and workspace per window.
- **Versions** (from Electron's `process.versions` and `vscode.version`): **VS Code 1.151.0** (round 1: 1.150.0),
  Electron 43.8.13, Chromium 150.0.7871.250. The smoke harness resolves the newest stable VS Code, which moved
  between rounds. Plain import (iii) reproduces round 1's numbers (B stuck 27.2–27.6 and 35.3–36.1 s/min, against
  27.2–30.3 and 35.6–36.9 in round 1).
- **Fixtures**: `scripts/perf/largeBpmnModel.mjs`, 50 per row. 500 nodes = 10 rows (281 KB, 991 elements),
  1000 = 20 rows (568 KB, 1981; not a preset, built in the suite), 2000 = 40 rows (1.14 MB, 3961). In A, the label
  of `user_0_2` is replaced by `PEER-0`. B is always a 500-node model.
- **Layout**: as in round 1. A opens in group 1, `notes.txt` opens over it (A is hidden and retained), B opens beside
  in group 2 and stays visible.
- **The peer**: the smoke driver applies a `WorkspaceEdit` to A every 200 ms (`PEER-n` → `PEER-n+1`), 300 edits
  per minute, 0 skipped and 0 failed in phase 1 of all 78 windows.
- **B busy**: Playwright `mouse.wheel` over B's canvas every ~16 ms during phase 1.

### Conditions (env of the launched VS Code, read per render by the core)

| | env | what the hidden page does |
|---|---|---|
| (ii) current | none | Owed: nothing posted while hidden, one render on show. |
| (iii) plain import | `SPIKE_HIDDEN_PAGE=import` | Round 1's switch: posted every render, throttle `max(300 ms, last import)`. No re-post on show. |
| (iv) cadence 2 s / 4× | `SPIKE_HIDDEN_PAGE=cadence SPIKE_CADENCE_FLOOR_MS=2000 SPIKE_CADENCE_FACTOR=4` | Posted every render, marked hidden. Throttle `max(2 s, 4 × last import)` after its last import. On show, the core posts the newest render unmarked and the page imports it at once if behind. |
| (v) cadence 4 s / 6× | `… FLOOR_MS=4000 … FACTOR=6` | As (iv), `max(4 s, 6 × last import)`. |
| (vi) post-only | `SPIKE_HIDDEN_PAGE=post-only` | Posted every render, marked post-only. The page records the receipt and skips the import. On show, as (iv). |

### Per window (one VS Code launch)

1. **Phase 1, 60 s**: the peer runs, A is hidden and B scrolls. This phase gives B's frames and A's imports.
2. The peer stops. Lag at stop is measured. The suite waits until hidden A holds the last edit (up to 30 s for
   iii–v, 3 s otherwise).
3. **Show after settle**: A is shown, the time to current is measured, then A is hidden again.
4. **Phase 2**: the peer runs again.
   - After 12 s, A is shown: **show while the stream runs**. The time until A holds the edit that was current at
     the show.
   - After 6 s shown, A is hidden. After 10 s more, the peer stops and A is shown at once: **show right after
     the stream stops**.

Sessions, all in the same container image:

| session | windows | order |
|---|---|---|
| 1 (13:04–14:00 UTC) | warm boot ×1, then 3 runs × {500, 2000} × 5 conditions, then warm boot ×1 | conditions rotated per run and size |
| 2 (14:02–14:50) | 2 runs × {500: 5 conditions, 1000: iii/iv/v, 2000: 5 conditions} | rotated |
| 3 (14:51–15:43) | 2 runs × {500: iii/iv/v/vi, 1000: iii/iv/v, 2000: iii/iv/v/vi}, load gate < 3 before each window | rotated |

78 cadence windows plus 2 warm-boot windows, 0 failed.

## How it was measured

- **B's frames**: a `requestAnimationFrame` probe in B's page records `[Date.now(), delta]` for every frame. The raw
  series is kept in the JSON lines (`phase1.framesB`).
  - **stuck s/min**: the sum of deltas over 50 ms, per minute.
  - **freezes > 200 ms / > 1 s per min**: single frames over those lengths.
  - **freeze burst**: frames over 200 ms joined when less than 600 ms apart, so that an import's freeze and its
    0.2 s tail count as one burst.
  - **responsive gap**: the time between bursts. B's p99 frame of 17 ms shows it ran at 60 fps in those gaps.
- **A's imports**: the instrumentation in `WebviewDocumentSync.importText` (start, end, `PEER-n` token, revision).
  It is the same as round 1.
- **The lag at stream stop** has two parts.
  - In edits: the last edit's token minus the token of the last import that ended before the last edit.
  - In ms: the time between the edit that import carries and the last edit. A shows the document as it was that
    long before.
- **Current after stop**: from the last edit until the end of the import that carries it.
- **Time to current after show**: from the `vscode.open` call until the end of the first import that carries the
  edit current at the show, from page timestamps. It is 0 when A held it already. The count of imports and
  whether one was in flight at the show are recorded.
- **Hidden marks**: the core logs each render's outcome (`sent`, `sent:hidden`, `owed`). The page logs each
  received render with its mark. In iv–vi, 409–417 of 443–451 renders per window were hidden-marked. The rest
  went to the shown page in phase 2. Show after settle: in iv and v the core re-posted once unmarked and the page,
  being current, imported nothing (every window). In ii and vi it imported once.
- **CPU and memory**: Electron `app.getAppMetrics()` over phase 1, for the webview renderer (A and B) and the
  extension host. Electron divides by 12 cores; the tables show × 12, the share of one core.
- **Warm boot proxy**: B (500 nodes) opened first, cold. Then, in the same window, `warm-<size>-<trial>.bpmn`
  opened in group 1 (B's tab is hidden behind it), timed from `vscode.open` until the new page's first import ends.
  The editor is closed and the next one opened. 3 trials × {500, 2000} per window, in alternating order, 2 windows.
- **Load**: `/proc/loadavg` read inside the container (the kernel's, so the whole VM's) before each window, at the
  start and end of phase 1 and after it. It was also sampled every 30 s outside the container.

## Results (quiet windows: 1-min load ≤ 4 at the start and end of phase 1; 43 of 78)

All-window ranges are in `logs/all-tables.md`, and every window is listed there with its load. They differ from
the quiet ranges mainly in the maxima (longest frame, import max). The conclusions are the same.

### B, the visible tab, while its canvas scrolls

| size | condition | windows | fps | stuck s/min (frames > 50 ms) | longest frame ms | p99 frame ms | freezes > 200 ms /min | freezes > 1 s /min | freeze bursts /min | responsive gap between bursts, p50 (min) ms | load before → after |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 500 | (ii) current (owed) | 3 | 60.0 | 0.0 | 17 | 17 | 0.0 | 0.0 | 0.0 | – | 1.4–3.5 → 1.0–8.9 |
| 500 | (iii) plain import | 5 | 33.6–34.4 | 27.2–27.6 | 333–383 | 283–300 | 98.9–102.9 | 0.0 | 1.0 | none (one burst) | 0.5–2.6 → 0.7–4.7 |
| 500 | (iv) cadence 2 s / 4× | 4 | 52.4–52.9 | 7.1–7.7 | 333–350 | 33–50 | 26.0–27.0 | 0.0 | 26.0–27.0 | 2015–2018 (2000) | 1.0–2.3 → 0.5–4.3 |
| 500 | (v) cadence 4 s / 6× | 3 | 55.2–56.1 | 3.8–4.8 | 300–400 | 17 | 14.0 | 0.0 | 14.0 | 4012–4016 (4000) | 0.6–2.8 → 0.8–2.5 |
| 500 | (vi) post-only | 3 | 60.0 | 0.0 | 17 | 17 | 0.0 | 0.0 | 0.0 | – | 0.8–2.5 → 0.5–1.4 |
| 1000 | (iii) plain import | 3 | 27.8–27.9 | 33.8–33.9 | 650–833 | 583–600 | 50.0–51.0 | 0.0 | 24.0–29.0 | 631–633 (600) | 0.6–1.2 → 1.1–1.6 |
| 1000 | (iv) cadence 2 s / 4× | 2 | 46.6–47.1 | 13.5–14.0 | 667–717 | 83–100 | 19.9–20.0 | 0.0 | 19.9–20.0 | 2449–2463 (2186) | 1.1–1.5 → 1.1–2.0 |
| 1000 | (v) cadence 4 s / 6× | 2 | 50.7–51.4 | 9.0–9.7 | 700–750 | 17 | 13.0 | 0.0 | 13.0 | 4015–4025 (3996) | 0.5–3.0 → 0.7–1.2 |
| 2000 | (ii) current (owed) | 3 | 60.0 | 0.0–0.1 | 50–67 | 17 | 0.0 | 0.0 | 0.0 | – | 0.9–2.1 → 0.9–3.9 |
| 2000 | (iii) plain import | 4 | 24.7–25.6 | 35.3–36.1 | 1317–1883 | 1167–1233 | 41.0–48.4 | 22.0–25.0 | 20.8–23.0 | 661–760 (605) | 0.7–1.9 → 0.8–2.6 |
| 2000 | **(iv) cadence 2 s / 4×** | 3 | 44.8–46.2 | **14.2–15.5** | **1317–1783** | 17 | 13.0–17.9 | **9.9–11.0** | 9.9–11.0 | **4543–4687** (3899) | 0.8–1.8 → 0.6–15.7 |
| 2000 | **(v) cadence 4 s / 6×** | 4 | 49.4–50.2 | **10.0–10.9** | **1283–1317** | 17 | 11.0–13.0 | **7.0–7.8** | 7.0–7.8 | **6671–7131** (6434) | 0.6–2.9 → 0.5–6.1 |
| 2000 | (vi) post-only | 4 | 60.0 | 0.0 | 17–33 | 17 | 0.0 | 0.0 | 0.0 | – | 0.7–2.8 → 0.4–1.8 |

All 7 windows at 2000 nodes:

- (iv): stuck 14.4, 13.9, 14.8, 15.5, 14.1, 14.2, 14.9 s/min. Longest frame 1.32–2.08 s.
- (v): stuck 11.7, 10.1, 10.9, 12.0, 11.0, 10.1, 10.0 s/min. Longest frame 1.28–2.18 s; the 2.18 s is from the
  window at load 15.7–22.7.

At 500 nodes under plain import, B is never responsive for more than ~0.3 s: the bursts merge into one.

### One freeze = one import (every hidden import in the quiet windows)

| size | condition | imports | import ms p50 (min–max) | B's longest frame during it, ms p50 (min–max) | frame − import, p50 ms | imports followed by a second stall > 100 ms | that stall, ms p50 (max); starts after the freeze, ms p50 |
|---|---|---|---|---|---|---|---|
| 500 | (iii) | 507 | 280 (246–379) | 267 (233–383) | −14 | (next import) | – |
| 500 | (iv) | 106 | 291 (241–366) | 267 (217–350) | −15 | 0 | – |
| 500 | (v) | 42 | 308 (261–411) | 300 (250–400) | −15 | 0 | – |
| 1000 | (iii) | 152 | 587 (535–844) | 567 (516–833) | −16 | (next import) | – |
| 1000 | (iv) | 40 | 609 (540–719) | 592 (517–717) | −15 | 5 | 117 (133); 339 |
| 1000 | (v) | 26 | 628 (565–762) | 617 (550–750) | −15 | 6 | 117 (117); 331 |
| 2000 | (iii) | 96 | 1234 (1132–1891) | 1217 (1117–1883) | −16 | 94 | 233 (400); 336 |
| 2000 | (iv) | 31 | 1212 (1093–1799) | 1200 (1083–1783) | −12 | 29 | 200 (333); 337 |
| 2000 | (v) | 29 | 1220 (1160–1330) | 1216 (1133–1317) | −13 | 28 | 217 (250); 336 |

The frame and the import have the same length, about 13 ms apart because of where rAF and `Date.now()` sample.
The cadence does not change it. The second stall at 2000 nodes is per import. Its cause was not investigated:
likely GC of the replaced diagram or deferred work after `importXML`. Under plain import at 500 and 1000 nodes the
"second stall" is just the next import, 300 ms or one import later.

### A, the hidden page

| size | condition | imports /min | import p50 / p95 / max ms | gap between imports p50 ms | importing s/min | lag at stream stop: edits, ms | current after stop ms | webview renderer CPU, % core | ext host CPU, % core | renderer RSS end / peak MB |
|---|---|---|---|---|---|---|---|---|---|---|
| 500 | (ii) current | 0 | – | – | 0 | the whole stream (300) | on show only | 4–6 | 2–3 | 275–280 / 345–374 |
| 500 | (iii) plain import | 99.3–102.6 | 276–285 / 308–341 / 341–379 | 300 | 28.6–28.9 | 2–4, 399–802 | 450–745 | 66–73 | 3–4 | 676–685 / 698–713 |
| 500 | (iv) 2 s / 4× | 26.7–26.9 | 278–308 / 339–365 / 342–448 | 2000 | 7.5–8.3 | 3–14, 600–2802 | 1955–2425 | 25–30 | 4–6 | 631–658 / 692–710 |
| 500 | (v) 4 s / 6× | 13.9 | 287–345 / 317–411 / 317–411 | 4000 | 4.1–4.9 | 17–21, 3403–4206 | 472–1376 | 13–15 | 3–4 | 436–468 / 470–548 |
| 500 | (vi) post-only | 0 | – | – | 0 | the whole stream (300) | on show only | 7 | 3–4 | 301–302 / 397–409 |
| 1000 | (iii) plain import | 50.4–50.8 | 579–592 / 658–676 / 662–844 | 578–592 | 30.0–30.2 | 4–9, 801–1800 | 1044–1177 | 79–82 | 6–7 | 850–872 / 923–933 |
| 1000 | (iv) 2 s / 4× | 19.8–19.9 | 601–609 / 672–705 / 679–719 | 2436 | 12.0–12.4 | 4–12, 800–2405 | 1155–2985 | 26–40 | 6 | 759–799 / 836–860 |
| 1000 | (v) 4 s / 6× | 12.9 | 615–666 / 710–762 / 710–762 | 4000 | 7.9–8.6 | 14–22, 2804–4402 | 944–2633 | 16–26 | 6 | 634–841 / 752–841 |
| 2000 | (ii) current | 0 | – | – | 0 | the whole stream (300) | on show only | 4–5 | 3 | 415–416 / 611–612 |
| 2000 | (iii) plain import | 22.4–24.9 | 1192–1326 / 1284–1789 / 1332–1891 | 1200–1319 | 30.1–30.6 | 8–20, 1601–4009 | 1742–2955 | 75–83 | 10–11 | 1088–1191 / 1208–1298 |
| 2000 | (iv) 2 s / 4× | 9.9–10.9 | 1161–1295 / 1319–1799 / 1319–1799 | 4610–5180 | 12.2–13.3 | 9–24, 1804–4803 | 2641–8743 | 31–52 | 9–11 | 981–1113 / 1269–1331 |
| 2000 | (v) 4 s / 6× | 7.0–8.0 | 1180–1233 / 1301–1330 / 1301–1330 | 7224–7354 | 8.6–9.8 | 7–44, 1400–8810 | 1455–7977 | 16–35 | 9–10 | 1045–1126 / 1228–1239 |
| 2000 | (vi) post-only | 0 | – | – | 0 | the whole stream (300) | on show only | 6–10 | 8–11 | 582–766 / 831–895 |

- The cadence behaves as built.
  - At 500 nodes the floor sets the gap: 2000 ms and 4000 ms.
  - At 2000 nodes the factor sets it: 4.6–5.2 s ≈ 4 × 1.2 s, and 7.2–7.4 s ≈ 6 × 1.2 s.
  - At 1000 nodes, (iv) is factor-bound (2.4 s) and (v) floor-bound (4.0 s).
- **Correctness held in every window (78/78)**: after the last show, A's last imported text equalled the document
  byte for byte (`modelEqualsDocument`). Every hidden-marked render arrived and was taken.
- Staleness is the price of the wider cadence. At 2000 nodes, under (v), the hidden page was up to 8.8 s (44 edits)
  behind when the stream stopped and became current 1.5–8.0 s later (all windows: up to 10.2 s). Under (iv): up to
  4.8 s (quiet; 7.4 s in all windows) and 2.6–8.7 s.

### Time to current after show

| size | condition | show after the stream stopped and A settled ms | show while the stream runs ms (imports; in flight at show) | show right after the stream stops ms (imports; in flight) |
|---|---|---|---|---|
| 500 | (ii) current | 499–537 | 427–533 (1; 0/3) | 366–655 (1; 0/3) |
| 500 | (iii) plain import | 0 | 162–485 (1; 3/5) | 271–780 (1–2; 2/5) |
| 500 | (iv) 2 s / 4× | 0 | 317–702 (1–2; 1/4) | 290–495 (1; 0/4) |
| 500 | (v) 4 s / 6× | 0 | 289–322 (1; 0/3) | 308–354 (1; 0/3) |
| 500 | (vi) post-only | 526–621 | 363–397 (1; 0/3) | 407–421 (1; 0/3) |
| 1000 | (iii) plain import | 0 | 690–800 (1; 0/3) | 1154–1445 (1–2; 2/3) |
| 1000 | (iv) 2 s / 4× | 0 | 689–929 (1–2; 1/2) | 628–676 (1; 0/2) |
| 1000 | (v) 4 s / 6× | 0 | 684–696 (1; 0/2) | 676–943 (1–2; 1/2) |
| 2000 | (ii) current | 1981–2665 | 1473–1593 (1; 0/3) | 1310–1471 (1; 0/3) |
| 2000 | (iii) plain import | 0 | 1157–1975 (1; 1/4) | 1784–2329 (1; 0/4) |
| 2000 | (iv) 2 s / 4× | 0 | 1157–1872 (1; 2/3) | 1220–2628 (1; 0/3) |
| 2000 | (v) 4 s / 6× | 0 | 1275–2204 (1–2; 1/4) | 1253–2202 (1–2; 1/4) |
| 2000 | (vi) post-only | 1722–1807 | 1291–1513 (1; 0/4) | 1297–1504 (1; 0/4) |

- With the cadence, a show imports at once. The worst case is the in-flight import plus one import, which is round
  1 review's item 8: up to 2.2 s at 2000 nodes (2.6 s in all windows), against 1.3–1.6 s for today's catch-up.
  Once A has settled, a show costs nothing.
- Today's catch-up after a 60 s hidden stream (ii, "settled") took 1.9–2.7 s at 2000 nodes, longer than the
  1.3–1.5 s after a 10 s hidden phase. Not investigated.

### Warm boot proxy (option B's boot on show)

| size | trials | `vscode.open` → first import starts ms | first import ms | `vscode.open` → first import ends ms (each) | p50 |
|---|---|---|---|---|---|
| 500 | 6 | 208–261 | 274–370 | 564, 571, 631, 533, 526, 492 | 548 |
| 2000 | 6 | 247–283 | 1109–1267 | 1506, 1436, 1550, 1440, 1475, 1373 | 1458 |

Window 1 ran at load 3.9–5.5 and window 2 at load 1.0–1.3. The ranges overlap; window 1's 500-node trials were
about 50 ms slower. A boot in a warm renderer is about 0.25 s plus one import. So option B on show costs about
what today's owed catch-up costs (one import), plus 0.21–0.28 s, plus the park transition, which was not measured.

## What this means

- **Per-post cost is negligible for the user**, so the core can keep posting every render to a hidden page. A
  host-side throttle (review item 16) would only save extension-host CPU (8–11 % of a core at 2000 nodes, 5–7
  edits/s of 1.14 MB) and renderer memory churn. It would not save any freeze.
- **The cadence works as a frequency knob.** The visible tab's stuck time is set by the factor: about
  `(1 / (1 + k)) × 60 s` plus a 0.2 s tail per import at 2000 nodes. It hardly depends on size once the factor
  dominates the floor. The size sets only the length of each freeze.
- **(v) 4 s / 6× meets the rule at 2000 nodes with margin.** (iv) 2 s / 4× does not reliably: 15.5 s in one quiet
  window.
- **The freeze length is the open question for the maintainer**: 0.3 s at 500 nodes, 0.6 s at 1000, 1.2–1.3 s at
  2000 (up to 1.9 s quiet, 2.2 s under load), 7–8 times a minute under (v) while a co-writer types. Only the
  element-level import ([#2989](https://github.com/Miragon/bpmn-modeler/issues/2989)) or parking can shorten it.
- **Text for the ADR and follow-up**:
  - Replace "`max(2 s, 4 × last import)`" with "`max(4 s, 6 × last import)`".
  - Bound show cost as "at most the in-flight import plus one import".
  - Bound staleness as "up to about 7 × the import length".
  - Make the acceptance read: "at 2000 nodes, stuck ≤ 15 s/min; longest single freeze ≈ one import (1.2–1.3 s
    measured)".

## Caveats

- **Load**: the VM was shared with another job's test runs, and the 1-min load reached 15–23. Each window records
  its load, and the aggregates use only windows ≤ 4 at the start and end of phase 1. Load spikes inside phase 1
  between the samples cannot be excluded. Under load, the longest frames grow (up to 2.2 s at 2000 nodes, 0.9 s at
  500), and stuck s/min hardly changes.
- **One renderer, one B**: as in round 1, B is one 500-node BPMN tab of the same extension. Other webviews were not
  opened. A visible DMN or Form editor of the same extension probably shares the renderer (same origin), but this
  was not measured.
- **Fixture**: the generated C7 model. Real diagrams with more labels, DI or extension elements may import slower
  per node, so use the page's own import duration for any threshold.
- **The tail stall** of ~0.2 s at 2000 nodes was characterised and not explained.
- **The 1000-node size** is not a preset (`{ rows: 20, perRow: 50 }`). It has 2–4 windows per condition and no
  (ii) or (vi), since those are 0 at every size.
- **The peer** is a `WorkspaceEdit` from another extension (A becomes dirty), as in round 1. A disk write while
  the document is clean was not measured.
- **Spike shortcuts**:
  - The hidden mark is an extra `spikeHidden` field assigned onto the `BpmnFileQuery`, not a protocol change.
  - The page treats the first unmarked render after marked ones as the show.
  - The core re-posts on show by reusing `OwedPosts`: a hidden post is sent and also recorded as owed.
  - The language post was left as in round 1: posted to the hidden page in every spike mode, with no cadence.
- **Not measured**: a minimised window (Xvfb), Theia, IntelliJ, memory over long runs (round 1's possible leak),
  the park transition itself.
- **VS Code moved to 1.151.0** between rounds. Plain import (iii) matches round 1 within its ranges.

## Prototype (committed on the spike branch)

- `libs/modeler-core/src/kernel/domain/pageVisibility.ts`: `SPIKE_HIDDEN_PAGE` modes `import`, `cadence` and
  `post-only`. `spikeHiddenMark(page)` returns `{ mode, floorMs, factor }` for a kept-hidden page, from
  `SPIKE_CADENCE_FLOOR_MS` (default 2000) and `SPIKE_CADENCE_FACTOR` (default 4). The core reads them at each
  render, so no rebuild is needed.
- `libs/modeler-core/src/editorSession/domain/owedPosts.ts`: in `cadence` and `post-only`, a document post to a
  kept-hidden page goes out and is also recorded as owed. On show the store calls the payer, which renders again,
  now unmarked.
- `libs/modeler-core/src/modeler/bpmn/service/BpmnModelerService.ts`: attaches `spikeHidden` to the render posted
  to a kept-hidden page and counts `sent:hidden`.
- `apps/bpmn-webview/src/service/documentSession.ts`:
  - `post-only` records the receipt and returns before importing.
  - `cadence` passes `{ hidden: { floorMs, factor } }` to the import throttle.
  - The first unmarked render after marked ones passes `{ urgent: true }`, or nothing if the page already holds
    that revision and nothing waits.
- `libs/editor-chrome/src/document/domain/importThrottle.ts`: the window is computed from the last import's end
  and duration and the waiting push's mark.
  - Hidden: `max(floorMs, factor × last import)`.
  - Shown: `max(300 ms, last import)`.
  - Urgent: at once, or right after the running import.
  - Unmarked behaviour is unchanged: the existing specs pass, plus `importThrottle.spike.spec.ts`.
- `libs/editor-chrome/src/document/service/hostImportScheduler.ts`: a shorter window re-arms the timer, so a show
  ends a longer hidden window early.
- `apps/vscode-plugin/test/smoke/spike-cadence.smoke.test.ts`: the suite. Env:
  - `SPIKE_SIZES`, `SPIKE_CONDITIONS`, `SPIKE_SIZE_CONDITIONS`, `SPIKE_RUNS`, `SPIKE_RUN_FROM`, `SPIKE_PEER_S`
  - `SPIKE_WARM_RUNS`, `SPIKE_WARM_WINDOWS`, `SPIKE_QUIET_LOAD`

  `run-in-container.mjs` forwards them. Not listed in `.github/vscode-smoke-suites.json`.

## Commands

```bash
cd /tmp/spike-3144
corepack yarn test libs/editor-chrome/src/document libs/modeler-core/src/editorSession libs/modeler-core/src/kernel apps/bpmn-webview/src/service  # 1985 passed
corepack yarn test libs/editor-chrome/src/document/domain/importThrottle.spike.spec.ts                                                            # 3 passed

# validation (500, iv and vi, 15 s, one warm trial)
SPIKE_RUNS=1 SPIKE_SIZES=500 SPIKE_CONDITIONS=cadence24,postonly SPIKE_PEER_S=15 SPIKE_WARM_RUNS=1 SPIKE_WARM_WINDOWS=1 \
  VSCODE_SMOKE_FILTER=spike-cadence flock /tmp/spike-3144-docker.lock node /tmp/spike-3144/apps/vscode-plugin/test/smoke/run-in-container.mjs
# session 1 (scripts/run1.sh)
SPIKE_RUNS=3 SPIKE_SIZES=500,2000 SPIKE_PEER_S=60 SPIKE_WARM_RUNS=3 SPIKE_WARM_WINDOWS=2 VSCODE_SMOKE_FILTER=spike-cadence \
  flock /tmp/spike-3144-docker.lock node /tmp/spike-3144/apps/vscode-plugin/test/smoke/run-in-container.mjs
# session 2 (scripts/run2.sh)
SPIKE_RUN_FROM=4 SPIKE_RUNS=2 SPIKE_SIZES=500,1000,2000 SPIKE_SIZE_CONDITIONS=1000=import+cadence24+cadence46 SPIKE_PEER_S=60 \
  SPIKE_WARM_WINDOWS=0 VSCODE_SMOKE_FILTER=spike-cadence flock /tmp/spike-3144-docker.lock node /tmp/spike-3144/apps/vscode-plugin/test/smoke/run-in-container.mjs
# session 3 (scripts/run3.sh)
SPIKE_RUN_FROM=6 SPIKE_RUNS=2 SPIKE_SIZES=500,1000,2000 SPIKE_CONDITIONS=import,cadence24,cadence46,postonly \
  SPIKE_SIZE_CONDITIONS=1000=import+cadence24+cadence46 SPIKE_PEER_S=60 SPIKE_WARM_WINDOWS=0 SPIKE_QUIET_LOAD=3 \
  VSCODE_SMOKE_FILTER=spike-cadence flock /tmp/spike-3144-docker.lock node /tmp/spike-3144/apps/vscode-plugin/test/smoke/run-in-container.mjs

# tables
python3 analyze.py --max-load 4 logs/run1.jsonl logs/run2.jsonl logs/run3.jsonl > logs/all-quiet-tables.md
python3 analyze.py logs/run1.jsonl logs/run2.jsonl logs/run3.jsonl > logs/all-tables.md
python3 freeze_vs_import.py --max-load 4 logs/run1.jsonl logs/run2.jsonl logs/run3.jsonl > logs/freeze-vs-import-quiet.md
```

Each container run installs (22–25 s) and builds (93–111 s) the working tree inside the container. Sessions took
58, 49 and 53 minutes.

## Files

- `report.md`: this report.
- `analyze.py`, `freeze_vs_import.py`: the analysis.
- `scripts/run1.sh`, `run2.sh`, `run3.sh`: the session scripts. They include the 30 s load sampler.
- `logs/run1.jsonl`, `run2.jsonl`, `run3.jsonl`: one JSON line per window. They hold B's raw frames, A's imports and
  received renders, the peer's edits, load, CPU and memory. `run0-validate.jsonl` is the trial run.
- `logs/all-quiet-tables.md`, `all-tables.md`, `run*-tables.md`, `freeze-vs-import-*.md`: generated tables, with
  every window listed.
- `logs/run*.log`: container output. `logs/run*-load.log`: load every 30 s. `logs/run*-tree.diff`: the tracked
  diff each session built. The untracked suite is the committed one.
- `spike-cadence.diff`: the prototype's diff against round 1's commit.
