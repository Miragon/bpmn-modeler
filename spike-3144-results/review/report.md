# Adversarial review of `spike-3144/decision.md`

Reviewer key: `review`. Scope: every number in the decision memo for
[#3144 [Spike] Keep a hidden BPMN page importing, or park it](https://github.com/Miragon/bpmn-modeler/issues/3144),
traced to `vscode/report.md`, `theia/report.md` and their raw logs. No container or app was run for this review;
only the raw files were re-read and re-aggregated.

`$S` = `/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-waspfish/bd409d41-8f5c-4334-91ad-1549116cdf43/scratchpad/spike-3144`.

## Verdict

**The recommendation stands with caveats.** The correctness premises of option A hold in the raw data of both
hosts: the switch had an effect (VS Code: 300–306 sent / 0 owed with the env, 0 sent / 300–301 owed without it;
Theia: `[keptHidden]` posts in A, C and D, 0 posts in B). Every post arrived, and the hidden page was byte-equal
to the document after the stream. Theia keeps a tab laid out. The Theia reference is correct (see 9).

The weak part is the cost side, and it is the part that decides between A and B:

- The recommended cadence was not built.
- Its derived benefit is optimistic at 2000 nodes. About 4 s per minute of B's stall is not import time.
- The single-freeze length stays at 1.2–2.1 s.
- B's on-show cost uses a cold-start proxy that is inflated.

The memo flags the cadence as unmeasured and makes the follow-up measurement a gate. The ADR text and the follow-up
issue still state derived and proxy numbers as measured facts. No blocker found.

## Numbers that trace cleanly to raw logs

Recomputed from `vscode/logs/run2-full.jsonl` and `run3-long.jsonl`, and from `theia/logs/aggregate-readable.txt`,
`theia/logs/matrix.log`, `theia/runs/*/result.json` and `theia/matrix-extra/J-*/run*/result.json`:

- B stuck 27.2 / 30.3 / 27.9 s (500) and 36.9 / 35.8 / 35.6 s (2000).
- Max frame 400–683 ms and 1367–1633 ms.
- Import p50 271–325 ms and 1179–1241 ms, max 387–691 ms and 1379–1649 ms.
- Sent/owed 300–306/0 vs 0/300–301.
- Byte-equality 12/12.
- Show imports 0 (A) vs 392–436 ms and 1343–1719 ms (today).
- CPU 66–69 % and 78–80 % of a core vs 3–5 %.
- Workbench max frame 16.8 ms.
- Page cost −59 to −62 MB and −254 to −269 MB.
- Peak RSS 699–721 MB and 1207–1251 MB vs 340–352 MB and 528–614 MB.
- Heap growth: (90.4−49.9) MB / 723 imports = 56 KB, and (76.3−49.3) MB / 697 = 39 KB.
- openA 1297–2073 ms and 2706–4332 ms.
- Theia: 120/120 posts handled; F hung 3/3 with `--owe`, plus hung trials try12, 13, 14, 18 (env off) and 19, so 3 + 5.
- Theia: J 3/3 `returned`; throttle 21/21 probes at 251 ms in the tab; bottom trailing import ≈ 1.17 s in 18/21.
- Theia `OwedPosts`: 44 lines (`owedPosts.ts`); `OwedPaneFile`: 42 lines (`owedPaneFile.ts`).
- The derived cadence shares hold arithmetically: (0.3 / 2.3) ≈ 13 % and (1.2 / 6.0) = 20 %, given the throttle
  measures its gap from import end to the next start (103 imports/min × 0.271 s ≈ 47 % busy confirms that).

## Issues

| # | Claim in memo | Problem | Severity |
|---|---|---|---|
| 1 | "With the cadence (derived, not measured): … B would be stuck about 7–8 s and 12 s per minute." Acceptance ≤ 15 s at 2000 nodes. | The derivation assumes B's stuck time equals A's import time. That holds at 500 nodes (stuck − Σimport = −1.7, +0.5, −1.4 s). It does not hold at 2000 nodes: stuck − Σimport = **+4.7, +3.8, +3.7 s per minute**, with 47–51 frames over 50 ms for 25–27 imports (about two stalls per import). The cadence still posts every render, 5 × 1.14 MB per second. If that excess is per post (receipt or structured clone) or not per import, it survives the cadence, and the 2000-node estimate becomes about 12 + 4 ≈ 16 s, above the 15 s gate. The memo also does not say that the cadence's benefit is the least certain input to the decision. | important |
| 2 | The cadence bounds the cost; "each single freeze still lasts one import". | The acceptance criteria bound only total stuck seconds. A single freeze stays 1.2–1.65 s at 2000 nodes in the short runs and up to 1.9–2.1 s in the long runs (`run2-full.jsonl` long 2000: max 2079 ms; `run3-long.jsonl`: 1758, 1893 ms). It recurs every ~6 s. That is the visible UX cost, and option B has none of it. The criteria table says B "gains less than A", but on this criterion B wins outright, and the memo never weighs a per-freeze bound. | important |
| 3 | B's cost on show: "Proxy: first open of A, 1.3–2.1 s (500) and 2.7–4.3 s (2000)". ADR text: "parking (a boot of about 1.3–4.3 s on show …)". | `openA` (`spike-hidden-page.smoke.test.ts` l.376–381) is the **first custom editor of a fresh window**. It includes extension activation and the spawn of the webview renderer process. A parked page would boot in an already running renderer. The warm-renderer number is in the same raw data: `openB` (500 nodes, second page) is **0.99–1.55 s**. So the 500-node proxy is inflated by about 0.3–0.5 s, and the 2000-node range has no warm counterpart. The ADR text drops the word "proxy" and states this as a measured boot. | important |
| 4 | Machine: "load average 0.8–3.2 … Conditions were compared within one session." | `vscode/logs/run2-load.log`: 5.71–6.74 at 10:11:30–10:12:30, 5.06 at 10:13:00 (window 500/current/run 1, started 10:12:45), and **5.21 / 5.89 at 10:22:00 / 10:22:30**. That is the peer phase of window 500/import/run 2 (10:20:54–10:22:41), the outlier of every 500-node (iii) range: 81 imports/min, gap 366 ms, p95 575, max 691 ms, max frame 683 ms, stuck 30.3 s. The spike coincides with the Theia agent's trial runs `try7`/`try8` (10:22–10:23), which ran in the VM without `flock`. The memo's upper bounds "0.27–0.69 s", "0.4–0.68 s" and "27–30 s" partly reflect outside load. The load range is misreported. | important |
| 5 | Memo and TH: the hosts were measured separately; TH says the VS container overlapped only "matrix round 1". | The docker lock serialized only container runs. The Theia runs (in the VM, no container) overlapped VS session 1 (trials 10:10–11:04) and **all three rounds** of the Theia matrix (11:04–11:27). `run3-load.log` shows `containers=1` until 11:27:05, during VS session 2's long runs (10:57:55–11:27:28). J (11:34–11:36) also overlapped throttle rounds 1 and 2. No cross-host number is compared, so no conclusion flips. The minute-1 vs minute-6 and heap-growth reads in session 2 were still taken under the bursty load of the other host. | nit |
| 6 | Timer throttling: "None in a retained tab … TH tab: 21/21 probes at full rate up to 330 s." | TH footnote 1 and `aggregate-readable.txt`: in **4 of 15** matrix probes of a hidden frame, the ten 50 ms timers took 9.1–10.0 s. Three were tab-hidden at Theia's default (A run 2: p95 9326 ms; C run 1; D run 2), one was ContentVisibility. A run 2's hidden burst trailing import took **936 ms** vs 321/327 ms. Throttling does occur in a Theia tab, intermittently and with an unexplained cause. The memo omits it. Imports were late, not lost, so the conclusion holds, but "None" is false. | important |
| 7 | Theia layout: "match a fresh open in 27/27 runs, and DI with alignToOrigin in 24/24, including an edit while hidden (C, D)." | 24 is the number of **all** completed matrix runs, not of the runs with align. Runs with align: C, D, E, H, I = 15, or 18 with J. The 27 includes B (env off, imports on show, so not a hidden import), E and G (bottom panel, which imports regardless of the switch), H and I (hidden modes Theia does not use) and J. The runs that test option A at Theia's default tab hiding are **A, C, D = 9**, and with align **C, D = 6**. All 6 pass, and the mechanism (`visibility:hidden`, real bbox) explains why, so the conclusion holds. The evidence is overstated about 3–4×. | important |
| 8 | Cost on show with the cadence: "at most one pending import, 0.27–0.69 s / 1.2–1.65 s". Follow-up: "Showing a page that is behind imports once and at once". #3142: "at most one pending import". | If an import is in flight when the tab is shown, the page finishes it and then imports the newest text: two imports, up to about 3.3 s at 2000 nodes, or 4 s with the long-run maxima. "At once" cannot interrupt an in-flight import in a serialized queue. The acceptance criterion and #3142's "show first is cheap" should allow for up to 1 in-flight plus 1 pending. | important |
| 9 | Theia reference correctness (requested check). | **No defect.** `run.mjs` makes the small edit only once in `--hiddenEdit` runs (`if (!hiddenEdit) await H.evaluate(smallEditInFrame)`). The reference `ref.bpmn` is the same v1 file, checked unchanged before open, with the same single edit. Spare 940/940 and Start 148,152 in D are therefore a like-for-like comparison. Minor: in E and G the reference opens in the main area while H sits in the bottom panel (different container size and zoom: 1.07/6.99 px metric deltas). | nit |
| 10 | "Removes the alive-but-stale state"; "No new page state … one window behind at most, as a shown page already is during its 300 ms throttle"; A' "keeps every guard against a stale page". | With the cadence, the window is `max(2 s, 4 × last import)`: 2 s at 500 nodes and 4.8–8.3 s at 2000 nodes with the measured 1.2–2.1 s imports, plus the import itself. That is 7–25× a shown page's lag. A' is rejected for staleness during a stream, while A with the cadence is also stale during a stream, bounded but by seconds. The hazards the epic lists (the page posting from an old model, Theia's flush without a revision check, [#2118](https://github.com/Miragon/bpmn-modeler/issues/2118)) shrink but do not vanish. "Removes" should read "bounds". The difference from A' is bounded vs unbounded staleness, which is still a valid reason to prefer A. | important |
| 11 | Timer throttling, VS: "the 1 s interval ticks 60/min in minutes 1 and 6". | True only at 500 nodes. At 2000 nodes: 45→47, 55→52, 56→53 ticks per minute, blocked by imports (VS §1c). | nit |
| 12 | Memory: "During an import the renderer's peak RSS doubles: 0.70–0.72 GB vs 0.34–0.35 GB …" | The (ii) value is Electron's lifetime `peakKb`, which is the **boot** of A and B (VS §1d says so). Against (ii)'s steady state (261–265 MB and 382–407 MB at end of phase), an import adds about +440 MB (500) and +800 MB (2000), about 2.7–3× steady state. "Doubles" understates it. It is also the whole renderer, with B included. | nit |
| 13 | "18 windows, 3 per size and condition, plus 6 runs of 7 minutes." | 18 already includes the 6 long runs (12 short + 2 long in session 1, 4 long in session 2). | nit |
| 14 | B frees "59–62 / 254–269 MB per parked page (measured as the cost of closing A)". | Closing frees the whole webview document. Parking keeps a blank page in the retained webview, so the measured value is an upper bound. | nit |
| 15 | "Theia keeps a tab laid out" generalised to Theia. | Only the tab-behind-tab path was measured. Other ancestor-hiding paths (a collapsed side or bottom panel, and probably a maximised panel hiding the main area) give `display:none` ancestors, with bbox 0 and the F hang. Theia reports those pages as visible, so they behave the same under every option, as the memo says for the bottom panel. The claim should name its scope. | nit |
| 16 | The cadence design: "A page kept hidden is posted every render … only its cadence is slower" (page-side throttle). | The data argue for throttling on the host side as well. The extension host spent 4–10 % of a core posting 279 KB / 1.14 MB five times a second, and issue 1's unexplained 2000-node excess may be per-post cost. Posting only the newest render per hidden window would remove both. The memo does not consider this, and the follow-up should measure it. | nit |

## What would make the recommendation solid

1. Build the cadence in the spike suite and measure at 2000 nodes. Report B's stuck seconds **and** its max single
   freeze. Split the 2000-node excess (issue 1) into per-post and per-import cost, for example with a run where
   the hidden page receives posts but skips the import.
2. Measure B's boot with a parked page in a warm renderer, or at least quote `openB` (0.99–1.55 s at 500 nodes) as
   the warm proxy. Keep the word "proxy" in the ADR text.
3. Repeat the 500/import/run 2 window under quiet load, or drop it from the ranges. Correct the load range to the
   logged 0.7–6.7.
4. Restate the Theia counts as 9 runs (A, C, D) and 6 with align. State the 4/15 intermittent timer throttling of a
   hidden Theia frame.

## Commands run (read-only)

```bash
S=/tmp/claude-1000/-home-dev-orca-workspaces-bpmn-modeler-waspfish/bd409d41-8f5c-4334-91ad-1549116cdf43/scratchpad/spike-3144
gh issue view 3144 --repo Miragon/bpmn-modeler; gh issue view 3141 --repo Miragon/bpmn-modeler
cat $S/decision.md $S/vscode/report.md $S/theia/report.md
# per-window numbers re-extracted from raw JSON lines (size, env, run, startedAt, openA/B, stuck, max frame,
# import count and p50/p95/max, sent/owed, equality, show imports); stuck − mean×n of import durations
python3 - < (inline) on $S/vscode/logs/run2-full.jsonl and run3-long.jsonl
cat $S/vscode/logs/run2-load.log $S/vscode/logs/run3-load.log $S/vscode/logs/run2-start
cat $S/theia/logs/aggregate-readable.txt $S/theia/logs/matrix.log $S/theia/logs/throttle.log
cat $S/theia/scripts/run.mjs; python3 over $S/theia/runs/try*/result.json and matrix-extra/J-*/run*/result.json
sed -n 360,430p,690,730p $S/vscode/spike-hidden-page.smoke.test.ts   # how openA/openB and on-show are timed
wc -l /tmp/spike-3144/libs/modeler-core/src/editorSession/domain/owedPosts.ts \
      /tmp/spike-3144/libs/modeler-core/src/diff/domain/owedPaneFile.ts
grep -o 'id="…"' $S/theia/tmp-ws-sencro/ref.bpmn   # Theia fixture size
```

Nothing was installed. No file outside `$S/review/` was changed.
