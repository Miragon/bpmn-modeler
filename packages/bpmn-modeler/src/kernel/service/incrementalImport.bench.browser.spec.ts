import { diff as bpmnJsDiff } from "bpmn-js-differ";
import { afterEach, describe, expect, it } from "vitest";

import { computeDiff } from "@miragon/bpmn-modeler-diff";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../../scripts/perf/largeBpmnModel.mjs";
import { createModeler } from "../../composition/createModeler";
import type { BpmnModeler } from "../../composition/presets/bpmnModeler";
import { afterPaint, mountWithPanel, removeMounts, wait } from "../../testing/surfaceMount";
import { exportSynchronously, importIncrementally, type PatchOutcome } from "./incrementalImport";

/*
 * SPIKE #2983 (not for merge): patch path against the full re-import on the
 * large model (#1677). Every number is printed as one `SPIKE_BENCH` line.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyService = any;

const WARMUP_RUNS = 2;
const MEASURED_RUNS = 7;
const TEST_TIMEOUT_MS = 900_000;

const opened: BpmnModeler[] = [];

afterEach(async () => {
    await afterPaint();
    for (const modeler of opened.splice(0)) modeler.destroy();
    removeMounts();
});

async function openModeler(xml: string): Promise<BpmnModeler> {
    const { container, panel } = mountWithPanel(1200, 800);
    const modeler = await createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
        linting: false,
    });
    opened.push(modeler);
    await modeler.loadDiagram(xml);
    return modeler;
}

function service(modeler: BpmnModeler, name: string): AnyService {
    return modeler.getService(name);
}

function element(modeler: BpmnModeler, id: string): AnyService {
    return service(modeler, "elementRegistry").get(id);
}

/** Resolves once the frame after the current task has painted. */
function nextPaint(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

interface FullImportTimings {
    total: number;
    toPaint: number;
    parse: number;
    clear: number;
    render: number;
    /** From render complete to the resolved reload: import.done listeners, view restore. */
    afterRender: number;
}

async function timeFullImport(modeler: BpmnModeler, xml: string): Promise<FullImportTimings> {
    const eventBus = service(modeler, "eventBus");
    const marks: Record<string, number> = {};
    const names = [
        "import.parse.start",
        "import.parse.complete",
        "import.render.start",
        "import.render.complete",
    ];
    const listeners = names.map((name) => {
        const listener = () => {
            marks[name] = performance.now();
        };
        eventBus.on(name, 5000, listener);
        return { name, listener };
    });
    const started = performance.now();
    await modeler.reloadDiagram(xml);
    const resolved = performance.now();
    const total = resolved - started;
    await nextPaint();
    const toPaint = performance.now() - started;
    for (const { name, listener } of listeners) eventBus.off(name, listener);
    return {
        total,
        toPaint,
        parse: marks["import.parse.complete"] - marks["import.parse.start"],
        clear: marks["import.render.start"] - marks["import.parse.complete"],
        render: marks["import.render.complete"] - marks["import.render.start"],
        afterRender: resolved - marks["import.render.complete"],
    };
}

async function timePatch(
    modeler: BpmnModeler,
    xml: string,
    strategy: "direct" | "modeling",
): Promise<PatchOutcome & { toPaint: number }> {
    const started = performance.now();
    const outcome = await importIncrementally(modeler, xml, { strategy });
    await nextPaint();
    return { ...outcome, toPaint: performance.now() - started };
}

function median(values: number[]): number {
    const sorted = [...values].sort((left, right) => left - right);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function round(value: number): number {
    return Math.round(value * 10) / 10;
}

type Row = Record<string, number>;

function summarise(rows: Row[]) {
    const keys = Object.keys(rows[0] ?? {});
    return Object.fromEntries(
        keys.map((key) => [
            key,
            {
                median: round(median(rows.map((row) => row[key]))),
                raw: rows.map((row) => round(row[key])),
            },
        ]),
    );
}

describe.each([2000, 5000] as const)("SPIKE #2983 patch vs full import, preset %i", (preset) => {
    it(
        "measures rename and move",
        async () => {
            const model = generateLargeC7Model(largeModelPresets[preset]);
            const seed = await openModeler(model.xml);
            const documentText = await seed.exportDiagram();
            seed.destroy();
            opened.splice(opened.indexOf(seed), 1);

            // One editor per path, so a patch is never measured on a DOM a full import just rebuilt.
            const local = await openModeler(documentText);
            const localModeling = await openModeler(documentText);
            const localFull = await openModeler(documentText);
            const peer = await openModeler(documentText);
            const renameId = "user_20_4";
            const moveId = "svc_20_3";

            const results: Record<string, Row[]> = { rename: [], move: [] };
            const outcomes: Record<string, string[]> = { rename: [], move: [] };
            const diffLibrary: Row[] = [];
            let previousText = documentText;

            for (let run = 0; run < WARMUP_RUNS + MEASURED_RUNS; run++) {
                for (const scenario of ["rename", "move"] as const) {
                    if (scenario === "rename") {
                        service(peer, "modeling").updateLabel(
                            element(peer, renameId),
                            `Renamed in run ${run}`,
                        );
                    } else {
                        service(peer, "modeling").moveElements([element(peer, moveId)], {
                            x: 0,
                            y: run % 2 === 0 ? 60 : -60,
                        });
                    }
                    let mark = performance.now();
                    const incoming = await peer.exportDiagram();
                    const saveXml = performance.now() - mark;
                    mark = performance.now();
                    const synchronousText = exportSynchronously(service(peer, "bpmnjs"));
                    const syncExport = performance.now() - mark;
                    expect(synchronousText).toBe(incoming);

                    await wait(50);
                    const direct = await timePatch(local, incoming, "direct");
                    await wait(50);
                    const viaModeling = await timePatch(localModeling, incoming, "modeling");
                    await wait(50);
                    const full = await timeFullImport(localFull, incoming);

                    if (scenario === "rename" && run >= WARMUP_RUNS && run < WARMUP_RUNS + 5) {
                        mark = performance.now();
                        await computeDiff(previousText, incoming);
                        const computeDiffMs = performance.now() - mark;
                        const { rootElement } = await service(local, "moddle").fromXML(
                            incoming,
                            "bpmn:Definitions",
                        );
                        mark = performance.now();
                        bpmnJsDiff(service(local, "bpmnjs").getDefinitions(), rootElement);
                        const differMs = performance.now() - mark;
                        diffLibrary.push({ computeDiffMs, bpmnJsDifferOnTreesMs: differMs });
                    }
                    previousText = incoming;

                    if (run < WARMUP_RUNS) continue;
                    outcomes[scenario].push(
                        `direct:${direct.result}${direct.reason ? `(${direct.reason})` : ""} modeling:${viaModeling.result}${viaModeling.reason ? `(${viaModeling.reason})` : ""}`,
                    );
                    results[scenario].push({
                        patchParse: direct.timings.parse,
                        patchCompare: direct.timings.compare,
                        patchApply: direct.timings.apply,
                        patchExport: direct.timings.export,
                        patchByteCompare: direct.timings.byteCompare,
                        patchTotal: direct.timings.total,
                        patchToPaint: direct.toPaint,
                        modelingApply: viaModeling.timings.apply,
                        modelingTotal: viaModeling.timings.total,
                        modelingToPaint: viaModeling.toPaint,
                        fullTotal: full.total,
                        fullToPaint: full.toPaint,
                        fullParse: full.parse,
                        fullClear: full.clear,
                        fullRender: full.render,
                        fullAfterRender: full.afterRender,
                        peerSaveXml: saveXml,
                        peerSyncExport: syncExport,
                    });
                }
            }

            console.log(
                `SPIKE_BENCH ${JSON.stringify({
                    preset,
                    textBytes: documentText.length,
                    elements: service(local, "elementRegistry").getAll().length,
                    userAgent: navigator.userAgent,
                    hardwareConcurrency: navigator.hardwareConcurrency,
                    rename: summarise(results.rename),
                    move: summarise(results.move),
                    renameOutcomes: outcomes.rename,
                    moveOutcomes: outcomes.move,
                    diffLibrary: summarise(diffLibrary),
                })}`,
            );
            expect(results.rename).toHaveLength(MEASURED_RUNS);
        },
        TEST_TIMEOUT_MS,
    );
});
