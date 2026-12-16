import { afterAll, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../../../scripts/perf/largeBpmnModel.mjs";
import { createModeler } from "../../../composition/createModeler";
import type { BpmnModeler } from "../../../composition/presets/bpmnModeler";
import { mountWithPanel, removeMounts } from "../../../testing/surfaceMount";
import { aspectConflicts, aspectReferences, patchPeerChange, peerAspects } from "./canvasPatch";

/*
 * SPIKE #2989 stage 2 (not for merge): a patched rename or move against the
 * full import (`reloadDiagram`) at 500 and 2000 nodes, headless Chromium,
 * median of 7 after 2 warm-ups, each run from the same base text. Also the
 * cost of the stack rule on a 50-entry stack.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const WARMUP = 2;
const RUNS = 7;
const TIMEOUT = 900_000;

const opened: BpmnModeler[] = [];
const lines: string[] = [];

afterAll(async () => {
    await commands.writeFile("spike-2989-results/patchTiming.jsonl", `${lines.join("\n")}\n`);
    for (const modeler of opened) modeler.destroy();
    removeMounts();
});

async function open(xml: string): Promise<BpmnModeler> {
    const { container, panel } = mountWithPanel(1200, 800);
    const modeler = await createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
    });
    opened.push(modeler);
    await modeler.loadDiagram(xml);
    return modeler;
}

const svc = (modeler: BpmnModeler, name: string): Any => modeler.getService(name);
const el = (modeler: BpmnModeler, id: string): Any => svc(modeler, "elementRegistry").get(id);

const nextPaint = (): Promise<void> =>
    new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
const round = (value: number): number => Math.round(value * 10) / 10;

describe("SPIKE #2989 stage 2: patch time against the full import", () => {
    for (const size of [500, 2000] as const) {
        it(
            `${size} nodes`,
            async () => {
                const generated = generateLargeC7Model(largeModelPresets[size]).xml;
                const local = await open(generated);
                // Our own serialization as the base, as the live text is after our first write.
                const base = await local.exportDiagram();
                await local.reloadDiagram(base);
                const peer = await open(base);

                const changes: Record<string, (m: BpmnModeler) => void> = {
                    rename: (m) => svc(m, "modeling").updateLabel(el(m, "user_0_4"), "Peer rename"),
                    move: (m) =>
                        svc(m, "modeling").moveElements([el(m, "svc_0_3")], { x: 0, y: 60 }),
                };
                for (const [name, change] of Object.entries(changes)) {
                    await peer.reloadDiagram(base);
                    change(peer);
                    const incoming = await peer.exportDiagram();

                    const patch: number[] = [];
                    const patchToPaint: number[] = [];
                    const full: number[] = [];
                    const fullToPaint: number[] = [];
                    const parts: Record<string, number[]> = {};
                    let lastResult = "";
                    for (let run = 0; run < WARMUP + RUNS; run++) {
                        await local.reloadDiagram(base);
                        await nextPaint();
                        let started = performance.now();
                        const outcome = await patchPeerChange(local, incoming);
                        const patched = performance.now() - started;
                        await nextPaint();
                        const patchedToPaint = performance.now() - started;
                        lastResult = `${outcome.result}${outcome.reason ? `: ${outcome.reason}` : ""}`;
                        expect(outcome.result).toBe("patched");

                        await local.reloadDiagram(base);
                        await nextPaint();
                        started = performance.now();
                        await local.reloadDiagram(incoming);
                        const imported = performance.now() - started;
                        await nextPaint();
                        const importedToPaint = performance.now() - started;
                        if (run < WARMUP) continue;
                        patch.push(patched);
                        patchToPaint.push(patchedToPaint);
                        full.push(imported);
                        fullToPaint.push(importedToPaint);
                        for (const [part, value] of Object.entries(outcome.timings)) {
                            (parts[part] ??= []).push(value);
                        }
                    }
                    lines.push(
                        JSON.stringify({
                            size,
                            change: name,
                            result: lastResult,
                            patchMedian: round(median(patch)),
                            patchToPaintMedian: round(median(patchToPaint)),
                            fullImportMedian: round(median(full)),
                            fullImportToPaintMedian: round(median(fullToPaint)),
                            patchParts: Object.fromEntries(
                                Object.entries(parts).map(([part, values]) => [
                                    part,
                                    round(median(values)),
                                ]),
                            ),
                            patchRuns: patch.map(round),
                            fullRuns: full.map(round),
                        }),
                    );
                }

                // The rule's cost: 50 local edits on the stack, then one peer change.
                await local.reloadDiagram(base);
                const modeling = svc(local, "modeling");
                for (let i = 0; i < 25; i++) {
                    modeling.updateLabel(el(local, `user_${i % 10}_2`), `Ours ${i}`);
                    modeling.moveElements([el(local, `svc_${i % 10}_1`)], { x: 0, y: 2 });
                }
                const commandStack = svc(local, "commandStack");
                await peer.reloadDiagram(await local.exportDiagram());
                changes.move(peer);
                const incoming = await peer.exportDiagram();
                const ruleRuns: number[] = [];
                let conflicts: string[] = [];
                let outcome: Awaited<ReturnType<typeof patchPeerChange>> | undefined;
                for (let run = 0; run < 5; run++) {
                    const started = performance.now();
                    const stack = aspectReferences(commandStack);
                    if (!outcome) outcome = await patchPeerChange(local, incoming);
                    conflicts = aspectConflicts(stack, peerAspects(outcome.plan!));
                    ruleRuns.push(performance.now() - started);
                }
                lines.push(
                    JSON.stringify({
                        size,
                        rule: {
                            stackActions: commandStack._stack.length,
                            canUndo: commandStack.canUndo(),
                            // First run includes the patch itself; the rest are the rule alone.
                            ruleOnlyMedianMs: round(median(ruleRuns.slice(1))),
                            conflicts,
                        },
                    }),
                );
            },
            TIMEOUT,
        );
    }
});
