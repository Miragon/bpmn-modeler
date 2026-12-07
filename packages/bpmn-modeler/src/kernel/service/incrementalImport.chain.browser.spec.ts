import type BpmnJsModeler from "bpmn-js/lib/Modeler";
import { is } from "bpmn-js/lib/util/ModelUtil";
import { afterEach, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../../scripts/perf/largeBpmnModel.mjs";
import { createModeler } from "../../composition/createModeler";
import type { BpmnModeler } from "../../composition/presets/bpmnModeler";
import { afterPaint, mountWithPanel, removeMounts, wait } from "../../testing/surfaceMount";
import { createDesignIqPeer } from "./designiq-peer/designIqPeer";
import { importIncrementally, type PatchOutcome } from "./incrementalImport";

/*
 * SPIKE #2983 (not for merge): a chain of consecutive peer changes through the
 * incremental import. The peer is designIQ-like (a plain bpmn-js Modeler with
 * the sticky moddle only, see designiq-peer/). Each step the peer imports the
 * shared text when it is not its own last export (designIQ's echo rule,
 * model-sync.ts:766), makes one change through its own modeling and exports
 * with saveXML({ format: true }); our side applies that text with the
 * incremental import and falls back to the full import when the prototype
 * says so. In "interleaved" runs our side makes a local edit after every
 * third peer step and its export becomes the shared text.
 *
 * Gated: VITE_CHAIN=1. One `SPIKE_CHAIN` line per step, one `SPIKE_CHAIN_SUMMARY` per run.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyService = any;

type Engine = "c7" | "c8";
type Source =
    | "c7-fixture-ours"
    | "gen500-raw"
    | "gen2000-raw"
    | "c8-fixture-raw"
    | "gen500-ours"
    | "c7-fixture-sticky";
type Mode = "peer-only" | "interleaved";

interface ChainRun {
    readonly name: string;
    readonly engine: Engine;
    readonly source: Source;
    readonly mode: Mode;
    readonly peerReimport: "on-change" | "always";
    /** "chainFixes": label DI kept from the incoming text, containment order applied (incrementalImport.ts). */
    readonly patch: "prototype" | "chainFixes" | "ownSerializerCheck";
    /** Write the shared text after every n-th step to .spike-chain-out (0: never). */
    readonly dumpEvery: number;
}

const STEPS = Number(import.meta.env.VITE_CHAIN_STEPS ?? 30);
const LOCAL_EVERY = 3;
const TEST_TIMEOUT_MS = 900_000;
const OUT = ".spike-chain-out";

const BASE_RUNS = [
    ...(["peer-only", "interleaved"] as const).flatMap(
        (mode) =>
            [
                { name: `c7-fixture-ours/${mode}`, engine: "c7", source: "c7-fixture-ours", mode },
                { name: `gen500-raw/${mode}`, engine: "c7", source: "gen500-raw", mode },
                { name: `gen2000-raw/${mode}`, engine: "c7", source: "gen2000-raw", mode },
                { name: `c8-fixture-raw/${mode}`, engine: "c8", source: "c8-fixture-raw", mode },
            ] as const,
    ),
    { name: "gen500-ours/peer-only", engine: "c7", source: "gen500-ours", mode: "peer-only" },
    {
        name: "gen500-raw/peer-only/peer-always-reimports",
        engine: "c7",
        source: "gen500-raw",
        mode: "peer-only",
        peerReimport: "always",
    },
    {
        name: "gen500-raw/interleaved/peer-always-reimports",
        engine: "c7",
        source: "gen500-raw",
        mode: "interleaved",
        peerReimport: "always",
    },
    ...(["peer-only", "interleaved"] as const).map(
        (mode) =>
            ({
                name: `c7-fixture-sticky/${mode}`,
                engine: "c7",
                source: "c7-fixture-sticky",
                mode,
            }) as const,
    ),
] as const;

const RUNS: ChainRun[] = (["prototype", "chainFixes", "ownSerializerCheck"] as const).flatMap((patch) =>
    BASE_RUNS.map((run) => ({
        peerReimport: "on-change" as const,
        ...run,
        name: `${patch}: ${run.name}`,
        patch,
        dumpEvery: patch !== "prototype" ? 0 : run.source === "gen2000-raw" ? 10 : 1,
    })),
);

const opened: BpmnModeler[] = [];
const peers: { peer: BpmnJsModeler; container: HTMLElement }[] = [];

afterEach(async () => {
    await afterPaint();
    for (const modeler of opened.splice(0)) modeler.destroy();
    for (const { peer, container } of peers.splice(0)) {
        peer.destroy();
        container.remove();
    }
    removeMounts();
});

async function openOurs(engine: Engine, xml: string): Promise<BpmnModeler> {
    const { container, panel } = mountWithPanel(1200, 800);
    const modeler = await createModeler(container, {
        engine,
        propertiesPanel: { parent: panel },
        linting: false,
    });
    opened.push(modeler);
    await modeler.loadDiagram(xml);
    return modeler;
}

function openPeer(): BpmnJsModeler {
    const container = document.createElement("div");
    container.style.cssText =
        "position:absolute;left:-20000px;top:0;width:1200px;height:800px;visibility:hidden";
    document.body.appendChild(container);
    const peer = createDesignIqPeer(container);
    peers.push({ peer, container });
    return peer;
}

async function startText(source: Source): Promise<string> {
    const seedExport = async (engine: Engine, xml: string) => {
        const seed = await openOurs(engine, xml);
        const text = await seed.exportDiagram();
        opened.splice(opened.indexOf(seed), 1);
        seed.destroy();
        return text;
    };
    switch (source) {
        case "c7-fixture-ours":
            return seedExport(
                "c7",
                await commands.readFile("../../resources/example-process/c7/example-process.bpmn"),
            );
        case "gen500-raw":
            return generateLargeC7Model(largeModelPresets[500]).xml;
        case "gen500-ours":
            return seedExport("c7", generateLargeC7Model(largeModelPresets[500]).xml);
        case "gen2000-raw":
            return generateLargeC7Model(largeModelPresets[2000]).xml;
        case "c7-fixture-sticky": {
            // A designIQ file with one sticky, written by the peer as its palette would create it.
            const ours = await seedExport(
                "c7",
                await commands.readFile("../../resources/example-process/c7/example-process.bpmn"),
            );
            const author = openPeer();
            await author.importXML(ours);
            const sticky = author
                .get<AnyService>("elementFactory")
                .create("shape", { type: "bpmiq:Sticky" });
            author
                .get<AnyService>("modeling")
                .createShape(sticky, { x: 700, y: 60 }, author.get<AnyService>("canvas").getRootElement());
            const { xml } = await author.saveXML({ format: true });
            return xml as string;
        }
        case "c8-fixture-raw":
            return commands.readFile(
                "../../resources/example-process/c8/restaurant-miranum-c8.bpmn",
            );
    }
}

interface Targets {
    rename: string[];
    move: string[];
    documentation: string[];
    "sticky-move": string[];
}

function editTargets(registry: AnyService): Targets {
    const shapes: AnyService[] = registry.filter(
        (element: AnyService) =>
            !element.labelTarget && !element.waypoints && element.parent && element.businessObject,
    );
    const task = (element: AnyService) =>
        is(element, "bpmn:Activity") && !is(element, "bpmn:SubProcess");
    const ids = (list: AnyService[]) => list.map((element) => element.id as string).sort();
    return {
        rename: ids(
            shapes.filter(
                (element) =>
                    task(element) ||
                    ((is(element, "bpmn:Gateway") || is(element, "bpmn:Event")) &&
                        element.label &&
                        element.businessObject.name),
            ),
        ),
        move: ids(
            shapes.filter(
                (element) =>
                    task(element) ||
                    is(element, "bpmn:Gateway") ||
                    (is(element, "bpmn:Event") && !is(element, "bpmn:BoundaryEvent")),
            ),
        ),
        documentation: ids(shapes.filter(task)),
        "sticky-move": ids(shapes.filter((element) => element.type === "bpmiq:Sticky")),
    };
}

type ChangeKind = "rename" | "move" | "documentation" | "sticky-move";

function peerChangeKind(step: number, targets: Targets): ChangeKind {
    if (step % 10 === 5 && targets["sticky-move"].length > 0) return "sticky-move";
    if (step % 6 === 0) return "documentation";
    return step % 2 === 1 ? "rename" : "move";
}

/** Applies one change through `modeler`'s own modeling; returns what it did. */
function applyChange(
    modeler: { get(name: string): AnyService },
    kind: ChangeKind,
    id: string,
    step: number,
    who: string,
): string {
    const element = modeler.get("elementRegistry").get(id);
    const modeling = modeler.get("modeling");
    if (kind === "rename") {
        const text =
            step % 3 === 0
                ? `${who} rename at step ${step}, long enough to wrap the label?`
                : `${who} ${step}`;
        modeling.updateLabel(element, text);
        return `rename ${id} -> "${text}"`;
    }
    if (kind === "move" || kind === "sticky-move") {
        const delta = { x: 0, y: Math.floor(step / 2) % 2 === 0 ? 30 : -30 };
        modeling.moveElements([element], delta);
        return `${kind} ${id} by ${delta.y}`;
    }
    const documentation = modeler
        .get("bpmnFactory")
        .create("bpmn:Documentation", { text: `${who} note ${step}` });
    modeling.updateProperties(element, { documentation: [documentation] });
    return `documentation ${id}`;
}

function pick<T>(list: readonly T[], step: number, stride: number, offset: number): T {
    return list[(step * stride + offset) % list.length];
}

// ── line diffs ──────────────────────────────────────────────────────────────

interface LineDiff {
    added: number;
    removed: number;
    capped?: boolean;
}

/** Myers edit script length between the line sequences, after trimming the common ends. */
function lineDiff(left: string, right: string, maxEdits = 30_000): LineDiff {
    if (left === right) return { added: 0, removed: 0 };
    const interned = new Map<string, number>();
    const intern = (text: string) =>
        Int32Array.from(text.split("\n"), (line) => {
            let code = interned.get(line);
            if (code === undefined) {
                code = interned.size;
                interned.set(line, code);
            }
            return code;
        });
    const a = intern(left);
    const b = intern(right);
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
        endA--;
        endB--;
    }
    const n = endA - start;
    const m = endB - start;
    if (n === 0 || m === 0) return { added: m, removed: n };
    const max = Math.min(n + m, maxEdits);
    const v = new Int32Array(2 * max + 2);
    for (let d = 0; d <= max; d++) {
        for (let k = -d; k <= d; k += 2) {
            let x =
                k === -d || (k !== d && v[max + k - 1] < v[max + k + 1])
                    ? v[max + k + 1]
                    : v[max + k - 1] + 1;
            let y = x - k;
            while (x < n && y < m && a[start + x] === b[start + y]) {
                x++;
                y++;
            }
            v[max + k] = x;
            if (x >= n && y >= m) {
                const removed = (d + n - m) / 2;
                return { added: d - removed, removed };
            }
        }
    }
    return { added: m, removed: n, capped: true };
}

/** The line with its attributes sorted; element text and everything else unchanged. */
function normalizedTag(line: string): string {
    const match = /^(\s*<[^\s/>]+)((?:\s+[^\s=]+="[^"]*")*)(\s*\/?>.*)$/.exec(line);
    if (!match) return line;
    const attributes = [...match[2].matchAll(/([^\s=]+)="([^"]*)"/g)]
        .map((attribute) => `${attribute[1]}="${attribute[2]}"`)
        .sort();
    return `${match[1]} ${attributes.join(" ")}${match[3]}`;
}

interface Difference {
    kinds: string[];
    onlyInFirst: number;
    onlyInSecond: number;
    edits: LineDiff;
    samples: string[];
}

/** Why two texts differ: definitions line, attribute order, line order, content. */
function classify(first: string, second: string): Difference | undefined {
    if (first === second) return undefined;
    const counts = new Map<string, number>();
    for (const line of first.split("\n")) counts.set(line, (counts.get(line) ?? 0) + 1);
    for (const line of second.split("\n")) counts.set(line, (counts.get(line) ?? 0) - 1);
    const onlyFirst: string[] = [];
    const onlySecond: string[] = [];
    for (const [line, count] of counts) {
        for (let index = 0; index < Math.abs(count); index++) {
            (count > 0 ? onlyFirst : onlySecond).push(line);
        }
    }
    const kinds = new Set<string>();
    const secondNormalized = new Map<string, number>();
    for (const line of onlySecond) {
        const key = normalizedTag(line);
        secondNormalized.set(key, (secondNormalized.get(key) ?? 0) + 1);
    }
    const matchedSecond = new Map<string, number>();
    for (const line of onlyFirst) {
        if (/<(bpmn:)?definitions\s/.test(line)) {
            kinds.add("definitions line");
            continue;
        }
        const key = normalizedTag(line);
        if ((secondNormalized.get(key) ?? 0) > (matchedSecond.get(key) ?? 0)) {
            matchedSecond.set(key, (matchedSecond.get(key) ?? 0) + 1);
            kinds.add("attribute order");
            continue;
        }
        kinds.add("content only in first");
    }
    for (const line of onlySecond) {
        if (/<(bpmn:)?definitions\s/.test(line)) continue;
        const key = normalizedTag(line);
        const matched = matchedSecond.get(key) ?? 0;
        if (matched > 0) {
            matchedSecond.set(key, matched - 1);
            continue;
        }
        kinds.add(
            /documentation/.test(line) ? "documentation only in second" : "content only in second",
        );
    }
    const edits = lineDiff(first, second);
    if (edits.added + edits.removed > onlyFirst.length + onlySecond.length) {
        kinds.add("line order");
    }
    return {
        kinds: [...kinds],
        onlyInFirst: onlyFirst.length,
        onlyInSecond: onlySecond.length,
        edits,
        samples: [
            ...onlyFirst.slice(0, 2).map((line) => `- ${line.trim().slice(0, 220)}`),
            ...onlySecond.slice(0, 2).map((line) => `+ ${line.trim().slice(0, 220)}`),
        ],
    };
}

// ── canvas comparison ───────────────────────────────────────────────────────

function canvasSnapshot(modeler: BpmnModeler): Map<string, string> {
    const registry = modeler.getService<AnyService>("elementRegistry");
    const roots = new Set(modeler.getService<AnyService>("canvas").getRootElements());
    const snapshot = new Map<string, string>();
    for (const element of registry.getAll() as AnyService[]) {
        if (roots.has(element)) continue;
        const geometry = element.waypoints
            ? element.waypoints.map((point: AnyService) => `${point.x},${point.y}`).join(" ")
            : `${element.x},${element.y},${element.width},${element.height}`;
        const text = registry.getGraphics(element)?.textContent ?? "";
        snapshot.set(
            element.id,
            [
                element.type,
                element.parent?.id,
                geometry,
                element.hidden ? "hidden" : "",
                element.businessObject?.name ?? "",
                text,
            ].join("|"),
        );
    }
    return snapshot;
}

function compareCanvas(patched: BpmnModeler, reference: BpmnModeler) {
    const left = canvasSnapshot(patched);
    const right = canvasSnapshot(reference);
    const samples: string[] = [];
    let mismatches = 0;
    for (const id of new Set([...left.keys(), ...right.keys()])) {
        if (left.get(id) === right.get(id)) continue;
        mismatches++;
        if (samples.length < 3) samples.push(`${id}: ${left.get(id)} != ${right.get(id)}`);
    }
    return { mismatches, elements: right.size, samples };
}

// ── statistics ──────────────────────────────────────────────────────────────

function median(values: number[]): number | undefined {
    if (values.length === 0) return undefined;
    const sorted = [...values].sort((left, right) => left - right);
    const middle = Math.floor(sorted.length / 2);
    return round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
}

function round(value: number): number {
    return Math.round(value * 10) / 10;
}

function shortReason(outcome: PatchOutcome): string | undefined {
    if (outcome.result === "patched") return undefined;
    return (outcome.reason ?? "")
        .replace(/^(\S+) (added|changed its type|moved to another parent)$/, "<id> $2")
        .replace(/^no canvas element for \S+$/, "no canvas element for <id>")
        .replace(/^\S+ needs a new label shape$/, "<id> needs a new label shape")
        .replace(/^element count \d+ -> \d+$/, "element count changed")
        .replace(/^plane \S+ draws other elements$/, "plane draws other elements");
}

function listenerCount(modeler: BpmnJsModeler, event: string): number {
    let count = 0;
    let listener = modeler.get<AnyService>("eventBus")._listeners[event];
    while (listener) {
        count++;
        listener = listener.next;
    }
    return count;
}

// ── the chain ───────────────────────────────────────────────────────────────

async function runChain(run: ChainRun) {
    const start = await startText(run.source);
    const local = await openOurs(run.engine, start);
    const reference = await openOurs(run.engine, start);
    const peer = openPeer();
    await peer.importXML(start);
    // designIQ sets lastExport to the text it imported (model-sync.ts:837).
    let peerLastExport = start;
    let shared = start;
    const targets = editTargets(peer.get("elementRegistry"));
    const localTargets = editTargets(local.getService("elementRegistry"));
    const runDir = `${OUT}/${run.name.replace(/[/: ]+/g, "__")}`;
    if (run.dumpEvery > 0) await commands.writeFile(`${runDir}/00-start.bpmn`, start);

    const rows: AnyService[] = [];
    for (let step = 1; step <= STEPS; step++) {
        // ── peer step
        let mark = performance.now();
        const reimported = run.peerReimport === "always" || shared !== peerLastExport;
        if (reimported) await peer.importXML(shared);
        const peerImportMs = performance.now() - mark;
        const kind = peerChangeKind(step, targets);
        const id = pick(targets[kind], step, 7, 1);
        mark = performance.now();
        const peerAction = applyChange(peer, kind, id, step, "Peer");
        const peerEditMs = performance.now() - mark;
        mark = performance.now();
        const { xml } = await peer.saveXML({ format: true });
        const peerSaveMs = performance.now() - mark;
        const peerText = xml as string;
        const peerChurn = lineDiff(shared, peerText);
        peerLastExport = peerText;
        shared = peerText;
        if (run.dumpEvery > 0 && step % run.dumpEvery === 0) {
            await commands.writeFile(
                `${runDir}/${String(step).padStart(2, "0")}-peer.bpmn`,
                peerText,
            );
        }

        // ── our side
        await wait(20);
        let outcome: PatchOutcome;
        try {
            outcome = await importIncrementally(local, peerText, {
                chainFixes: run.patch !== "prototype",
                ownSerializerCheck: run.patch === "ownSerializerCheck",
            });
        } catch (error) {
            outcome = {
                result: "fallback",
                reason: `full import failed: ${String(error).slice(0, 200)}`,
                items: 0,
                timings: {
                    parse: 0,
                    compare: 0,
                    apply: 0,
                    export: 0,
                    byteCompare: 0,
                    ownSerialize: 0,
                    fallback: 0,
                    total: 0,
                },
            };
        }
        if (run.dumpEvery > 0 && outcome.rejectedExport) {
            await commands.writeFile(
                `${runDir}/${String(step).padStart(2, "0")}-rejected.bpmn`,
                outcome.rejectedExport,
            );
        }
        const ours = await local.exportDiagram();
        const echo = classify(ours, peerText);
        mark = performance.now();
        await reference.reloadDiagram(peerText);
        const referenceFullImportMs = performance.now() - mark;
        const canvas = compareCanvas(local, reference);

        const row: AnyService = {
            run: run.name,
            step,
            peer: {
                action: peerAction,
                reimported,
                importMs: round(peerImportMs),
                editMs: round(peerEditMs),
                saveMs: round(peerSaveMs),
                churn: peerChurn,
            },
            ours: {
                result: outcome.result,
                reason: shortReason(outcome),
                items: outcome.items,
                totalMs: round(outcome.timings.total),
                fallbackMs: round(outcome.timings.fallback),
                parseMs: round(outcome.timings.parse),
                compareMs: round(outcome.timings.compare),
                applyMs: round(outcome.timings.apply),
                exportMs: round(outcome.timings.export),
                ownSerializeMs: round(outcome.timings.ownSerialize),
                mismatch: outcome.rejectedExport
                    ? classify(outcome.rejectedExport, outcome.expectedText ?? peerText)
                    : undefined,
            },
            echo: echo ?? "identical",
            stickiesInShared: (peerText.match(/<bpmiq:sticky\b/g) ?? []).length,
            peerSetup:
                step === 1
                    ? {
                          moddlePrefixes: peer
                              .get<AnyService>("moddle")
                              .getPackages()
                              .map((pkg: { prefix: string }) => pkg.prefix),
                          stickyPersistence: Boolean(peer.get("stickyPersistence")),
                          saveXmlStartListeners: listenerCount(peer, "saveXML.start"),
                      }
                    : undefined,
            canvas,
            referenceFullImportMs: round(referenceFullImportMs),
        };

        // ── our local edit
        if (run.mode === "interleaved" && step % LOCAL_EVERY === 0) {
            const localStep = step / LOCAL_EVERY;
            const localKind: ChangeKind = localStep % 2 === 1 ? "rename" : "move";
            const localId = pick(localTargets[localKind], step, 11, 3);
            const localAction = applyChange(
                { get: (name) => local.getService(name) },
                localKind,
                localId,
                step,
                "Ours",
            );
            const ourText = await local.exportDiagram();
            row.local = {
                action: localAction,
                churn: lineDiff(shared, ourText),
                difference: classify(shared, ourText)?.kinds,
            };
            shared = ourText;
            if (run.dumpEvery > 0 && step % run.dumpEvery === 0) {
                await commands.writeFile(
                    `${runDir}/${String(step).padStart(2, "0")}-ours.bpmn`,
                    ourText,
                );
            }
        }
        console.log(`SPIKE_CHAIN ${JSON.stringify(row)}`);
        rows.push(row);
    }
    return { start, rows };
}

function summarise(run: ChainRun, start: string, rows: AnyService[]) {
    const patched = rows.filter((row) => row.ours.result === "patched");
    const fallbacks = rows.filter((row) => row.ours.result === "fallback");
    const reasons: Record<string, number> = {};
    for (const row of fallbacks) {
        const kinds = row.ours.mismatch?.kinds?.join("+");
        const key = kinds ? `${row.ours.reason} [${kinds}]` : row.ours.reason;
        reasons[key] = (reasons[key] ?? 0) + 1;
    }
    const byKind = (kind: string) => {
        const ofKind = rows.filter((row) => row.peer.action.startsWith(kind));
        return `${ofKind.filter((row) => row.ours.result === "patched").length}/${ofKind.length}`;
    };
    return {
        run: run.name,
        textBytes: start.length,
        steps: rows.length,
        patched: `${patched.length}/${rows.length}`,
        patchedAfterStep1: `${patched.filter((row) => row.step > 1).length}/${rows.length - 1}`,
        patchedByKind: {
            rename: byKind("rename"),
            move: byKind("move"),
            documentation: byKind("documentation"),
            stickyMove: byKind("sticky-move"),
        },
        fallbackSteps: fallbacks.map((row) => row.step),
        reasons,
        patchTotalMedianMs: median(patched.map((row) => row.ours.totalMs)),
        fallbackTotalMedianMs: median(fallbacks.map((row) => row.ours.totalMs)),
        fallbackWastedMedianMs: median(
            fallbacks.map((row) => row.ours.totalMs - row.ours.fallbackMs),
        ),
        referenceFullImportMedianMs: median(rows.map((row) => row.referenceFullImportMs)),
        echoIdentical: `${rows.filter((row) => row.echo === "identical").length}/${rows.length}`,
        echoOnlyDefinitionsLine: rows.filter(
            (row) =>
                row.echo !== "identical" &&
                row.echo.kinds.length === 1 &&
                row.echo.kinds[0] === "definitions line",
        ).length,
        echoLinesPerStep: rows.map((row) =>
            row.echo === "identical" ? 0 : row.echo.edits.added + row.echo.edits.removed,
        ),
        peerChurnPerStep: rows.map((row) => row.peer.churn.added + row.peer.churn.removed),
        localChurn: rows
            .filter((row) => row.local)
            .map((row) => `${row.step}:${row.local.churn.added + row.local.churn.removed}`),
        canvasMismatchSteps: rows
            .filter((row) => row.canvas.mismatches > 0)
            .map((row) => `${row.step}:${row.canvas.mismatches}`),
        peerReimports: rows.filter((row) => row.peer.reimported).length,
        stickiesInSharedPerStep: rows.some((row) => row.stickiesInShared > 0)
            ? rows.map((row) => row.stickiesInShared)
            : undefined,
        peerSetup: rows[0]?.peerSetup,
    };
}

describe.runIf(import.meta.env.VITE_CHAIN === "1")("SPIKE #2983 incremental import chain", () => {
    it.each(RUNS)(
        "$name",
        async (run) => {
            const { start, rows } = await runChain(run);
            console.log(
                `SPIKE_CHAIN_SUMMARY ${JSON.stringify({
                    ...summarise(run, start, rows),
                    userAgent: navigator.userAgent,
                })}`,
            );
            expect(rows).toHaveLength(STEPS);
        },
        TEST_TIMEOUT_MS,
    );
});
