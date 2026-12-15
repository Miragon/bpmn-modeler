// Aggregates the matrix: per condition, the outcome of each run and p50/p95/max of the timings.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { summarize } from "./analyze.mjs";

const root = process.argv[2];
const pct = (xs, p) => {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const stats = (xs) => (xs.length ? { n: xs.length, p50: pct(xs, 50), p95: pct(xs, 95), max: Math.max(...xs) } : { n: 0 });

const out = {};
for (const cond of readdirSync(root).sort()) {
    const runs = readdirSync(path.join(root, cond)).filter((r) => existsSync(path.join(root, cond, r, "result.json"))).sort();
    const rows = [];
    const t = { writeToImportedMs: [], hiddenImportMs: [], showToImportedMs: [], showToDrawnPollMs: [], burstHiddenImportMs: [], burstShownImportMs: [], hiddenTimers10x50: [], hiddenRaf: [], otherTimers10x50: [], otherRaf: [] };
    for (const run of runs) {
        const r = JSON.parse(readFileSync(path.join(root, cond, run, "result.json"), "utf8"));
        const s = summarize(r);
        const imports = r.counters?.imports ?? [];
        const first = imports[0];
        if (first && r.importedWhileHidden && first.start >= r.steps.outsideWrite && first.end <= r.steps.show) {
            t.writeToImportedMs.push(first.end - r.steps.outsideWrite);
            t.hiddenImportMs.push(first.end - first.start);
        }
        if (first && !r.importedWhileHidden && first.start >= r.steps.show) t.showToImportedMs.push(first.end - r.steps.show);
        if (r.showToDrawnMs != null) t.showToDrawnPollMs.push(r.showToDrawnMs);
        for (const x of r.burst?.imports ?? []) if (x.end) t.burstHiddenImportMs.push(x.end - x.start);
        for (const x of r.shownBurst?.imports ?? []) if (x.end) t.burstShownImportMs.push(x.end - x.start);
        if (r.hiddenTiming) { t.hiddenTimers10x50.push(r.hiddenTiming.timers10x50); t.hiddenRaf.push(r.hiddenTiming.rafPerSecond); }
        if (r.visibleTimingOther) { t.otherTimers10x50.push(r.visibleTimingOther.timers10x50); t.otherRaf.push(r.visibleTimingOther.rafPerSecond); }
        rows.push({
            run,
            ok: r.ok,
            error: r.error?.split("\n")[0],
            importedWhileHidden: r.importedWhileHidden,
            hiddenEditEvaluate: r.hiddenEditEvaluate,
            hungTop: Array.isArray(r.hungStack) ? r.hungStack.filter((l) => /align|afterSync|sendChanges|execute/.test(l)).join(" < ") : r.hungStack,
            widget: s.hiddenWidget && `${s.hiddenWidget.display}/${s.hiddenWidget.visibility}/cv=${s.hiddenWidget.contentVisibility}/tf=${s.hiddenWidget.transform}/iframe=${s.hiddenWidget.iframeRect.width}x${s.hiddenWidget.iframeRect.height}/client=${s.hiddenWidget.iframeClient.w}x${s.hiddenWidget.iframeClient.h}`,
            ancestry: s.hiddenWidget?.hiddenAncestry,
            frame: s.hiddenFrame && `${s.hiddenFrame.visibilityState} inner=${s.hiddenFrame.inner.w}x${s.hiddenFrame.inner.h} container=${s.hiddenFrame.container?.w}x${s.hiddenFrame.container?.h}`,
            hiddenLayerBBox: r.hiddenAfterImport?.activeLayerBBox,
            hiddenVsShownLayoutDiffs: s.labelDiffHiddenVsShownAfter?.layoutDiffs.length,
            hiddenVsShownMaxLen: s.labelDiffHiddenVsShownAfter?.maxLenDelta,
            afterEditVsRefLayoutDiffs: s.labelDiffAfterEditVsRef?.layoutDiffs.length,
            afterEditVsRefMaxLen: s.labelDiffAfterEditVsRef?.maxLenDelta,
            afterEditVsRefMaxBBox: s.labelDiffAfterEditVsRef?.maxBBoxDelta,
            diDiffCount: s.diDiff?.length,
            startX: s.startX,
            spareX: s.spareX,
            msgs: s.msgs && { host: s.msgs.hostPostsDelivered.join(","), inner: s.msgs.innerReceived.join(","), imports: s.msgs.pageImports.join(",") },
            burst: s.burst && {
                hostDoc: s.burst.hostDocPostsDelivered, outerDoc: s.burst.outerDocMsgs, innerDoc: s.burst.innerDocMsgs,
                received: s.burst.pageReceived, receipts: s.burst.pageReceipts, imports: s.burst.pageImports,
                lastHidden: s.burst.lastTokenHidden, lastShown: s.burst.lastTokenShown, pageToHost: s.burst.outerPageToHost,
            },
            shownBurst: s.shownBurst && { received: s.shownBurst.pageReceived, imports: s.shownBurst.pageImports, last: s.shownBurst.lastToken },
        });
    }
    out[cond] = { rows, timings: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, stats(v)])) };
}
console.log(JSON.stringify(out, null, 1));
