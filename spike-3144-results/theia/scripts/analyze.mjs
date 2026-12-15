// Compares a run's hidden page against its fresh reference and summarizes message counts.
import { readFileSync } from "node:fs";

export function diOf(xml) {
    const out = {};
    const shapeRe = /<bpmndi:BPMN(Shape|Edge) id="[^"]*" bpmnElement="([^"]+)"[^>]*>([\s\S]*?)<\/bpmndi:BPMN\1>/g;
    for (const m of xml.matchAll(shapeRe)) {
        const [, kind, id, body] = m;
        const labelMatch = /<bpmndi:BPMNLabel>\s*<dc:Bounds x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/.exec(body);
        const bodyNoLabel = body.replace(/<bpmndi:BPMNLabel>[\s\S]*?<\/bpmndi:BPMNLabel>/, "");
        const b = /<dc:Bounds x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/.exec(bodyNoLabel);
        const wps = [...bodyNoLabel.matchAll(/<di:waypoint x="([^"]+)" y="([^"]+)"/g)].map((w) => [+w[1], +w[2]]);
        out[id] = {
            kind,
            bounds: b ? b.slice(1).map(Number) : null,
            label: labelMatch ? labelMatch.slice(1).map(Number) : null,
            waypoints: wps.length ? wps : null,
        };
    }
    return out;
}

export function diffDi(a, b) {
    const diffs = [];
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const x = JSON.stringify(a[id] ?? null);
        const y = JSON.stringify(b[id] ?? null);
        if (x !== y) diffs.push({ id, hidden: a[id] ?? null, ref: b[id] ?? null });
    }
    return diffs;
}

/**
 * Layout: model bounds, line breaks (tspan count and text) and tspan x/y. Sub-pixel text metrics
 * (getComputedTextLength, getBBox) are reported as the largest difference instead.
 */
export function diffLabels(a, b) {
    const layoutDiffs = [];
    let maxLenDelta = 0;
    let maxBBoxDelta = 0;
    for (const id of Object.keys(b.labels)) {
        const x = a.labels[id];
        const y = b.labels[id];
        const layout = (l) => l && JSON.stringify({ label: l.label, shape: l.shape, lines: l.tspans.map((t) => [t.text, t.x, t.y]) });
        if (layout(x) !== layout(y)) {
            layoutDiffs.push({ id, hidden: x && { label: x.label, lines: x.tspans.map((t) => t.text), bbox: x.bbox }, ref: y && { label: y.label, lines: y.tspans.map((t) => t.text), bbox: y.bbox } });
            continue;
        }
        if (!x || !y) continue;
        x.tspans.forEach((t, i) => (maxLenDelta = Math.max(maxLenDelta, Math.abs(t.len - y.tspans[i].len))));
        if (x.bbox && y.bbox) for (const k of ["x", "y", "w", "h"]) maxBBoxDelta = Math.max(maxBBoxDelta, Math.abs(x.bbox[k] - y.bbox[k]));
    }
    return { layoutDiffs, maxLenDelta: Math.round(maxLenDelta * 100) / 100, maxBBoxDelta: Math.round(maxBBoxDelta * 100) / 100 };
}

export function summarize(r) {
    const s = {
        ok: r.ok,
        spikeImport: r.spikeImport,
        align: r.align,
        mode: r.mode,
        bottom: r.bottom,
        hiddenEdit: r.hiddenEdit,
        mainPanelHiddenMode: r.mainPanelHiddenMode,
        importedWhileHidden: r.importedWhileHidden,
        hiddenImportLatencyMs: r.hiddenImportLatencyMs,
        showToDrawnMs: r.showToDrawnMs,
        hiddenWidget: r.widgetHidden?.[0] && {
            cls: r.widgetHidden[0].widgetClass,
            display: r.widgetHidden[0].display,
            visibility: r.widgetHidden[0].visibility,
            contentVisibility: r.widgetHidden[0].contentVisibility,
            transform: r.widgetHidden[0].transform,
            iframeRect: r.widgetHidden[0].iframeRect,
            iframeClient: r.widgetHidden[0].iframeClient,
            hiddenAncestry: r.widgetHidden[0].hiddenAncestry.map((a) => `${a.tag}${a.id ? "#" + a.id.slice(0, 30) : ""}.${String(a.cls).split(" ").slice(0, 4).join(".")}: display=${a.display} visibility=${a.visibility} cv=${a.contentVisibility} transform=${a.transform}`),
        },
        hiddenFrame: r.hiddenProbeBefore && {
            visibilityState: r.hiddenProbeBefore.visibilityState,
            inner: r.hiddenProbeBefore.inner,
            container: r.hiddenProbeBefore.container,
        },
        hiddenTiming: r.hiddenTiming,
        visibleTimingOther: r.visibleTimingOther,
    };
    if (r.hiddenAfterImport && r.shownAfter) s.labelDiffHiddenVsShownAfter = diffLabels(r.hiddenAfterImport, r.shownAfter);
    s.viewport = { hiddenAfterImport: r.hiddenAfterImport?.viewportTransform, shownAfter: r.shownAfter?.viewportTransform, ref: r.refShown?.viewportTransform };
    s.hiddenAfterImportFrame = r.hiddenAfterImport && { container: r.hiddenAfterImport.container, inner: r.hiddenAfterImport.inner, activeLayerBBox: r.hiddenAfterImport.activeLayerBBox, visibilityState: r.hiddenAfterImport.visibilityState };
    if (r.shownAfter && r.refShown) s.labelDiffShownAfterVsRef = diffLabels(r.shownAfter, r.refShown);
    if (r.shownAfterEdit && r.refAfterEdit) s.labelDiffAfterEditVsRef = diffLabels(r.shownAfterEdit, r.refAfterEdit);
    if (r.hiddenXml && r.refXml) {
        s.diDiff = diffDi(diOf(r.hiddenXml), diOf(r.refXml));
        s.spareX = { hidden: diOf(r.hiddenXml).Spare?.bounds?.[0], ref: diOf(r.refXml).Spare?.bounds?.[0] };
        s.startX = { hidden: diOf(r.hiddenXml).Start_H?.bounds, ref: diOf(r.refXml).Start_H?.bounds };
    }
    const docPosts = (r.posts ?? []).filter((p) => p.type === "BpmnFileQuery" && p.step === "delivered");
    s.msgs = r.counters && {
        hostPostsDelivered: (r.posts ?? []).filter((p) => p.step === "delivered").map((p) => `${p.type}${p.revision !== undefined ? "@" + p.revision : ""}[${p.page}]`),
        outerHostToPage: r.counters.outer.filter((m) => m.dir === "host->page").map((m) => `${m.channel}:${m.type ?? ""}${m.rev !== undefined ? "@" + m.rev : ""}`),
        innerReceived: r.counters.inner.map((m) => `${m.type}${m.rev !== undefined ? "@" + m.rev : ""}`),
        pageReceivedDocs: r.counters.received.map((x) => `${x.revision}:${x.receipt}`),
        pageImports: r.counters.imports.map((x) => `${x.revision}:${x.ok}:${x.end - x.start}ms`),
        docPostsDelivered: docPosts.length,
    };
    if (r.burst) {
        const b = r.burst;
        const posted = b.posts.filter((p) => p.type === "BpmnFileQuery" && p.step === "delivered");
        s.burst = {
            writes: b.writes.length,
            hostDocPostsDelivered: posted.length,
            hostDocPostRevisions: posted.map((p) => p.revision),
            hostPostsAll: b.posts.filter((p) => p.step === "delivered").length,
            hostPostsByType: Object.entries(b.posts.filter((p) => p.step === "delivered").reduce((a, p) => ((a[p.type] = (a[p.type] ?? 0) + 1), a), {})),
            outerDocMsgs: b.outer.filter((m) => m.dir === "host->page" && m.type === "BpmnFileQuery").length,
            outerHostToPageAll: b.outer.filter((m) => m.dir === "host->page").length,
            outerPageToHost: Object.entries(b.outer.filter((m) => m.dir === "page->host").reduce((a, m) => { const k = `${m.channel}:${m.type ?? ""}`; a[k] = (a[k] ?? 0) + 1; return a; }, {})),
            innerDocMsgs: b.inner.filter((m) => m.type === "BpmnFileQuery").length,
            innerAll: b.inner.length,
            pageReceived: b.received.length,
            pageReceipts: Object.entries(b.received.reduce((a, x) => ((a[x.receipt] = (a[x.receipt] ?? 0) + 1), a), {})),
            pageImports: b.imports.length,
            importTokens: b.imports.map((x) => x.token),
            importMs: b.imports.map((x) => x.end - x.start),
            lastTokenHidden: b.lastTokenHidden,
            lastTokenShown: b.lastTokenShown,
        };
    }
    if (r.shownBurst) {
        s.shownBurst = { pageReceived: r.shownBurst.received.length, pageImports: r.shownBurst.imports.length, importMs: r.shownBurst.imports.map((x) => x.end - x.start), lastToken: r.shownBurst.lastToken };
    }
    return s;
}

if (process.argv[1]?.endsWith("analyze.mjs") && process.argv[2]) {
    for (const file of process.argv.slice(2)) {
        const r = JSON.parse(readFileSync(file, "utf8"));
        console.log(file);
        console.log(JSON.stringify(summarize(r), null, 1));
    }
}
