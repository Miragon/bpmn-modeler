import { afterEach, describe, expect, it } from "vitest";

import { generateLargeC7Model, largeModelPresets } from "../../../scripts/perf/largeBpmnModel.mjs";
import { createModeler } from "./composition/createModeler";
import type { BpmnModeler } from "./composition/presets/bpmnModeler";
import { mountWithPanel, removeMounts } from "./testing/surfaceMount";

/**
 * Spike #3037, way 2: how long a crossing blocks the page when the page applies
 * its own edit again: import of the peer's text, the replay, and the export of
 * the result. Skipped unless VITE_REPLAY_BLOCK=1; needs an otherwise idle machine.
 * Logs one `REPLAY_BLOCK_RESULT {json}` line per measurement:
 *
 *   VITE_REPLAY_BLOCK=1 corepack yarn workspace @miragon/bpmn-modeler \
 *     vitest run --project bpmn-modeler-browser --silent=false src/localEditReplayBlock.browser.spec.ts
 */

const ENABLED = import.meta.env.VITE_REPLAY_BLOCK === "1";
const WARM_UPS = 2;
const RUNS = 15;
const TIMEOUT_MS = 600_000;
const EDITED_ID = "user_0_2";
const ORIGINAL_NAME = "Review item 0/2";

type Size = keyof typeof largeModelPresets;

interface Shape {
    businessObject: { name?: string; get(key: string): unknown };
}

interface CommandStack {
    execute(command: string, context: unknown): unknown;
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

function p95(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    return (
        Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] * 10) /
        10
    );
}

function report(result: object): void {
    console.log(`REPLAY_BLOCK_RESULT ${JSON.stringify(result)}`);
}

async function openLarge(size: Size): Promise<{ surface: BpmnModeler; xml: string }> {
    const { xml } = generateLargeC7Model(largeModelPresets[size]);
    const { container, panel } = mountWithPanel(1200, 800);
    modeler = await createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
        linting: false,
    } as Parameters<typeof createModeler>[1]);
    await modeler.loadDiagram(xml);
    return { surface: modeler, xml };
}

/** The base text as a peer wrote it: the edited task under `name`, with a job priority of its own. */
function peerText(xml: string, name: string, priority: number): string {
    return xml.replace(
        `<bpmn:userTask id="${EDITED_ID}" name="${ORIGINAL_NAME}"`,
        `<bpmn:userTask id="${EDITED_ID}" name="${name}" camunda:jobPriority="${priority}"`,
    );
}

/** Times the root commands that run inside `during`: during a re-import only the replay issues one. */
function rootCommandTimer(surface: BpmnModeler): { durations: number[]; stop(): void } {
    const commandStack = surface.getService<CommandStack>("commandStack");
    const execute = commandStack.execute.bind(commandStack);
    const durations: number[] = [];
    let depth = 0;
    commandStack.execute = (command, context) => {
        const start = depth === 0 ? performance.now() : 0;
        depth++;
        try {
            return execute(command, context);
        } finally {
            depth--;
            if (depth === 0) durations.push(performance.now() - start);
        }
    };
    return {
        durations,
        stop: () => {
            commandStack.execute = execute;
        },
    };
}

interface Measured {
    totals: number[];
    longestTasks: number[];
}

/** Runs `prepare` untimed, then times `step` with the longest task it caused. */
async function measure(
    prepare: (run: number) => void,
    step: (run: number) => Promise<unknown>,
): Promise<Measured> {
    const totals: number[] = [];
    const longestTasks: number[] = [];
    for (let run = 0; run < WARM_UPS + RUNS; run++) {
        prepare(run);
        await new Promise((resolve) => setTimeout(resolve, 50));
        let longest = 0;
        const observer = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) longest = Math.max(longest, entry.duration);
        });
        observer.observe({ type: "longtask" });
        const start = performance.now();
        await step(run);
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

function summary(measured: Measured): object {
    return {
        totalMedianMs: median(measured.totals),
        totalP95Ms: p95(measured.totals),
        longestTaskMedianMs: median(measured.longestTasks),
        longestTaskP95Ms: p95(measured.longestTasks),
        longestTaskMaxMs: Math.round(Math.max(...measured.longestTasks)),
    };
}

describe.skipIf(!ENABLED)("the replay block", () => {
    it.each([500, 2000] as const)(
        "of a crossing with one replayed rename at %i nodes",
        async (size) => {
            const { surface, xml } = await openLarge(size);
            const modeling = surface.getService<{ updateLabel(shape: Shape, text: string): void }>(
                "modeling",
            );
            const edited = (): Shape =>
                surface.getService<{ get(id: string): Shape }>("elementRegistry").get(EDITED_ID);
            const nameOf = (run: number): string => (run === 0 ? ORIGINAL_NAME : `Local ${run}`);
            let kept = 0;
            const replayCommands: number[] = [];

            const timer = rootCommandTimer(surface);
            const crossing = await measure(
                (run) => modeling.updateLabel(edited(), nameOf(run + 1)),
                async (run) => {
                    timer.durations.splice(0);
                    await surface.reloadDiagram(peerText(xml, nameOf(run), run));
                    await surface.exportDiagram();
                    const bo = edited().businessObject;
                    if (
                        bo.name === nameOf(run + 1) &&
                        bo.get("camunda:jobPriority") === String(run)
                    ) {
                        kept++;
                    }
                    replayCommands.push(...timer.durations);
                },
            );
            timer.stop();

            // The peer holds the page's name, so nothing is left to replay.
            let shownName = "";
            const readShownName = (): void => {
                shownName = edited().businessObject.name ?? "";
            };
            const plain = await measure(readShownName, (run) =>
                surface.reloadDiagram(peerText(xml, shownName, 100 + run)),
            );
            const plainWithExport = await measure(readShownName, async (run) => {
                await surface.reloadDiagram(peerText(xml, shownName, 200 + run));
                await surface.exportDiagram();
            });
            const exportAlone = await measure(
                () => undefined,
                () => surface.exportDiagram(),
            );

            report({
                measurement: "crossing",
                nodes: size,
                reloadReplayExport: summary(crossing),
                reloadOnlyNoReplay: summary(plain),
                reloadExportNoReplay: summary(plainWithExport),
                exportAlone: summary(exportAlone),
                bothKeptRuns: kept,
                runs: WARM_UPS + RUNS,
                replayRootCommandsPerCrossing: replayCommands.length / (WARM_UPS + RUNS),
                replayCommandMedianMs: median(replayCommands.slice(WARM_UPS)),
                replayCommandP95Ms: p95(replayCommands.slice(WARM_UPS)),
            });
            expect(kept).toBe(WARM_UPS + RUNS);
        },
        TIMEOUT_MS,
    );
});
