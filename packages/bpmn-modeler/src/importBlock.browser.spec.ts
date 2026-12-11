import { afterEach, describe, expect, it, vi } from "vitest";

import { generateLargeC7Model, largeModelPresets } from "../../../scripts/perf/largeBpmnModel.mjs";
import { createModeler } from "./composition/createModeler";
import type { BpmnModeler } from "./composition/presets/bpmnModeler";
import { dryRunImport } from "./kernel/service/upstreamInternals/importInternals";
import { mountWithPanel, removeMounts } from "./testing/surfaceMount";

/**
 * How long a re-import blocks the page, for every change on the kernel's import
 * path to record (budget: 150 ms at 500 nodes). Skipped unless VITE_IMPORT_BLOCK=1;
 * needs an otherwise idle machine. Logs one `IMPORT_BLOCK_RESULT {json}` line per
 * measurement:
 *
 *   VITE_IMPORT_BLOCK=1 corepack yarn workspace @miragon/bpmn-modeler \
 *     vitest run --project bpmn-modeler-browser --silent=false src/importBlock.browser.spec.ts
 */

const ENABLED = import.meta.env.VITE_IMPORT_BLOCK === "1";
const WARM_UPS = 2;
const RUNS = 15;
const TIMEOUT_MS = 600_000;

type Size = keyof typeof largeModelPresets;

interface Moddle {
    fromXML(xml: string, type: string): Promise<{ rootElement: unknown }>;
}

let modeler: BpmnModeler | undefined;

afterEach(() => {
    modeler?.destroy();
    modeler = undefined;
    removeMounts();
});

function median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    const value =
        sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
    return Math.round(value * 10) / 10;
}

function report(result: object): void {
    console.log(`IMPORT_BLOCK_RESULT ${JSON.stringify(result)}`);
}

async function openLarge(size: Size): Promise<{ modeler: BpmnModeler; texts: [string, string] }> {
    const { xml } = generateLargeC7Model(largeModelPresets[size]);
    const { container, panel } = mountWithPanel(1200, 800);
    modeler = await createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
        linting: false,
    } as Parameters<typeof createModeler>[1]);
    await modeler.loadDiagram(xml);
    const renamed = xml.replace(/name="([^"]*)"/, 'name="$1 renamed"');
    return { modeler, texts: [renamed, xml] };
}

/** Runs `step` once per run after the warm-ups, with the longest task each run caused. */
async function measure(
    step: (run: number) => Promise<unknown>,
): Promise<{ totals: number[]; longestTasks: number[] }> {
    const totals: number[] = [];
    const longestTasks: number[] = [];
    for (let run = 0; run < WARM_UPS + RUNS; run++) {
        let longest = 0;
        const observer = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) longest = Math.max(longest, entry.duration);
        });
        observer.observe({ type: "longtask" });
        const start = performance.now();
        await step(run).catch(() => undefined);
        const total = performance.now() - start;
        // Long tasks are delivered after the task that ran them.
        await new Promise((resolve) => setTimeout(resolve, 50));
        observer.disconnect();
        if (run >= WARM_UPS) {
            totals.push(total);
            longestTasks.push(longest);
        }
    }
    return { totals, longestTasks };
}

describe.skipIf(!ENABLED)("the import block", () => {
    it(
        "of a re-import at 500 nodes",
        async () => {
            const { modeler: surface, texts } = await openLarge(500);

            const { totals, longestTasks } = await measure((run) =>
                surface.reloadDiagram(texts[run % 2]),
            );

            report({
                measurement: "reload",
                nodes: 500,
                reloadMedianMs: median(totals),
                longestTaskMedianMs: median(longestTasks),
                longestTaskMaxMs: Math.round(Math.max(...longestTasks)),
            });
            expect(totals).toHaveLength(RUNS);
        },
        TIMEOUT_MS,
    );

    it.each([500, 2000, 5000] as const)(
        "of the guard's parts at %i nodes",
        async (size) => {
            const { modeler: surface, texts } = await openLarge(size);
            const moddle = surface.getService<Moddle>("moddle");
            const parsed = await moddle.fromXML(texts[0], "bpmn:Definitions");

            const parse = await measure(() => moddle.fromXML(texts[0], "bpmn:Definitions"));
            const walk = await measure(() => dryRunImport(parsed.rootElement));
            const parses = vi.spyOn(moddle, "fromXML");
            await surface.reloadDiagram(texts[1]);

            report({
                measurement: "guard",
                nodes: size,
                parseMedianMs: median(parse.totals),
                dryWalkMedianMs: median(walk.totals),
                parsesPerAcceptedImport: parses.mock.calls.length,
            });
            expect(parses).toHaveBeenCalledTimes(1);
        },
        TIMEOUT_MS,
    );

    it.each([500, 2000] as const)(
        "of a rejected text at %i nodes",
        async (size) => {
            const { modeler: surface, texts } = await openLarge(size);
            const cutInHalf = texts[1].slice(0, Math.floor(texts[1].length / 2));
            const withoutDiagram = texts[1].replace(
                /\s*<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/,
                "",
            );

            const cut = await measure(() => surface.reloadDiagram(cutInHalf));
            const noDiagram = await measure(() => surface.reloadDiagram(withoutDiagram));

            report({
                measurement: "rejection",
                nodes: size,
                cutInHalfMedianMs: median(cut.totals),
                withoutDiagramMedianMs: median(noDiagram.totals),
            });
            expect(cut.totals).toHaveLength(RUNS);
        },
        TIMEOUT_MS,
    );
});
