import { afterEach, describe, expect, it } from "vitest";

import { generateLargeC7Model, largeModelPresets } from "../../../scripts/perf/largeBpmnModel.mjs";
import { createModeler } from "./composition/createModeler";
import type { BpmnModeler } from "./composition/presets/bpmnModeler";
import { DIAGRAM_RELOADS } from "./kernel/domain/diagramReloadsName";
import { type DiagramReloads, redrawDiagram } from "./kernel/service/diagramReloads";
import { afterPaint, mountWithPanel, removeMounts } from "./testing/surfaceMount";

/**
 * How long a peer's rename or move takes to reach the canvas, as a patch and
 * as the full import, on the generator's text and on our own export of it.
 * The generator's text never patches: the import gives each exclusive gateway's
 * DI `isMarkerVisible`, which the text lacks, so the export check fails and
 * the time is the full import's after a refused patch.
 * Skipped unless VITE_PEER_PATCH_BENCH=1; needs an otherwise idle machine.
 * Logs one `PEER_PATCH_BENCH {json}` line per measurement:
 *
 *   VITE_PEER_PATCH_BENCH=1 corepack yarn workspace @miragon/bpmn-modeler \
 *     vitest run --project bpmn-modeler-browser --silent=false src/peerPatchBench.browser.spec.ts
 */

const ENABLED = import.meta.env.VITE_PEER_PATCH_BENCH === "1";
const WARM_UPS = 2;
const RUNS = 9;
const TIMEOUT_MS = 900_000;

const TASK = "user_1_2";

type Size = keyof typeof largeModelPresets;
type Text = "generator" | "our export";
type Change = "rename" | "move";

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
    return Math.round(value);
}

/** The text after the peer's change, and the text before it again. */
function changed(text: string, change: Change): [string, string] {
    const pattern =
        change === "rename"
            ? new RegExp(`(id="${TASK}" name="[^"]*)(")`)
            : new RegExp(`(id="${TASK}_di"[^>]*>\\s*<dc:Bounds x=")(\\d+)(")`);
    const after = text.replace(pattern, (_whole, head: string, ...rest: string[]) =>
        change === "rename"
            ? `${head} renamed${rest[0]}`
            : `${head}${Number(rest[0]) + 40}${rest[1]}`,
    );
    expect(after).not.toBe(text);
    return [after, text];
}

async function open(size: Size, text: Text): Promise<string> {
    const { xml } = generateLargeC7Model(largeModelPresets[size]);
    const { container, panel } = mountWithPanel(1200, 800);
    modeler = await createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
        linting: false,
    });
    await modeler.loadDiagram(xml);
    if (text === "generator") return xml;
    const ours = await modeler.exportDiagram();
    await modeler.loadDiagram(ours);
    return ours;
}

/** Each reload's time until the frame after it painted, which is what the user waits for. */
async function measure(reload: (run: number) => Promise<unknown>): Promise<number[]> {
    const totals: number[] = [];
    for (let run = 0; run < WARM_UPS + RUNS; run++) {
        const start = performance.now();
        await reload(run);
        await afterPaint();
        if (run >= WARM_UPS) totals.push(performance.now() - start);
    }
    return totals;
}

describe.skipIf(!ENABLED)("a peer's change on a large model", () => {
    it.each<{ size: Size; text: Text; change: Change }>([
        { size: 2000, text: "generator", change: "rename" },
        { size: 2000, text: "generator", change: "move" },
        { size: 2000, text: "our export", change: "rename" },
        { size: 2000, text: "our export", change: "move" },
        { size: 5000, text: "generator", change: "rename" },
        { size: 5000, text: "generator", change: "move" },
        { size: 5000, text: "our export", change: "rename" },
        { size: 5000, text: "our export", change: "move" },
    ])(
        "$change at $size nodes, $text",
        async ({ size, text, change }) => {
            const start = await open(size, text);
            const texts = changed(start, change);
            const surface = modeler!;
            const reloads = surface.getService<DiagramReloads>(DIAGRAM_RELOADS);

            const full = await measure((run) => redrawDiagram(surface, texts[run % 2]));
            const outcomes: string[] = [];
            const patch = await measure(async (run) => {
                await surface.reloadDiagram(texts[run % 2]);
                outcomes.push(String(reloads.lastReload));
            });

            console.log(
                `PEER_PATCH_BENCH ${JSON.stringify({
                    size,
                    text,
                    change,
                    textBytes: start.length,
                    fullImportMedianMs: median(full),
                    patchMedianMs: median(patch),
                    patchOutcomes: [...new Set(outcomes)],
                    userAgent: navigator.userAgent,
                    hardwareConcurrency: navigator.hardwareConcurrency,
                })}`,
            );
            expect(outcomes).toEqual(
                Array<string>(WARM_UPS + RUNS).fill(text === "generator" ? "imported" : "patched"),
            );
        },
        TIMEOUT_MS,
    );
});
