import { afterEach, describe, expect, it, vi } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import type { BpmnWebviewCommand } from "../port/hostChannel";
import { type CrossingCounts, criteriaViolations } from "../testing/crossingCriteria";
import { applyLocalEdit, applyPeerEdit, isSkipped, type OpEffect } from "../testing/crossingOps";
import {
    mulberry32,
    parseSeeds,
    type PlannedOp,
    type PlannedStep,
    planSteps,
    scheduleDigest,
} from "../testing/crossingSchedule";
import { ImportLog } from "../testing/importLog";
import { interceptMethod } from "../testing/interceptMethod";
import type { LandedOp } from "../testing/landingOrder";
import { changedFacts, elementFacts } from "../testing/modelFacts";
import { modelGraph } from "../testing/modelGraph";
import { NOTICE_DELAY_MS } from "../testing/noticeFold";
import {
    driftBetween,
    isKept,
    judgePlacement,
    relationOf,
    unexplained,
    visibilityOf,
} from "../testing/placementOracle";
import { judgedHistory } from "../testing/playedRoutes";
import { IMPORT_TIMEOUT_MS, pause, untilQuiescent } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

// A CI runner under load has taken more than the default 20 s to settle a larger model.
const READY_TIMEOUT_MS = 60_000;

/**
 * The crossing simulation's stepped part, run in every PR: one local person
 * and three peers edit the small model, each step a local edit crossing a
 * peer's write. Every structural edit kind of `crossingSchedule.ts` meets
 * every crossing kind once, 28 steps. A crossing is forced by holding the
 * messages of one direction and waiting on events, not by timing, so a seed
 * replays the same interleaving. The run is judged by the facts each edit
 * must leave (`placementOracle.ts`) against the epic's criteria
 * (`crossingCriteria.ts`) and logs one `PEER_STEPS_RESULT {json}` line.
 *
 * Seed 1 took 30 s on a loaded machine, most of it the quiet period
 * `untilQuiescent` waits out after each step for a late sync.
 * VITE_PEER_STEPS_SEEDS runs other seeds (`2,5`, `1-20`).
 */

const SEEDS = parseSeeds(String(import.meta.env.VITE_PEER_STEPS_SEEDS ?? "1"));
const PEOPLE = 4;
const STEP_TIMEOUT_MS = 8_000;

interface Saver {
    saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
}

interface CommandStack {
    canUndo(): boolean;
    undo(): void;
}

interface LocalLanding extends LandedOp {
    readonly crossedBy: OpEffect | undefined;
    /** How many imports the page had begun when the edit was made. */
    readonly importsBefore: number;
}

async function exportOf(webview: WebviewUnderTest): Promise<string> {
    return (await webview.surface.get<Saver>("bpmnjs").saveXML({ format: true })).xml ?? "";
}

async function ourSerialization(xml: string): Promise<string> {
    const webview = await WebviewUnderTest.boot(bootstrap, {
        xml,
        readyTimeoutMs: READY_TIMEOUT_MS,
    });
    try {
        return await exportOf(webview);
    } finally {
        webview.dispose();
    }
}

/** Plays `steps` on a webview opened on `opened`; resolves with what landed and what it saw. */
async function playSteps(seed: number, opened: string, steps: readonly PlannedStep[]) {
    const webview = await WebviewUnderTest.boot(bootstrap, {
        xml: opened,
        readyTimeoutMs: READY_TIMEOUT_MS,
    });
    const { host, surface } = webview;
    const imports = new ImportLog(surface, host);
    let syncsSent = 0;
    const restorePost = interceptMethod(
        host,
        "postMessage",
        (post) => (message: BpmnWebviewCommand) => {
            if (message.type === "SyncDocumentCommand") syncsSent++;
            post.call(host, message);
        },
    );
    const landed: LandedOp[] = [];
    const localLandings: LocalLanding[] = [];
    const skipped: string[] = [];
    const unsettled: number[] = [];

    const settle = async (step: number) => {
        const quiescence = await untilQuiescent(
            webview,
            () => imports.representedRevision,
            STEP_TIMEOUT_MS,
        );
        if (!quiescence.settled) unsettled.push(step);
    };
    const skip = (op: PlannedOp, reason: string) => {
        skipped.push(`${op.tag} ${reason}`);
        return undefined;
    };
    const local = (op: PlannedOp, step: number) => {
        const outcome = applyLocalEdit(surface, op, mulberry32(seed * 1_000 + step));
        return isSkipped(outcome)
            ? skip(op, outcome.skipped)
            : { effect: outcome, importsBefore: imports.records.length };
    };
    // A peer edits the document as it stands now.
    const peerEdit = (op: PlannedOp) => {
        const outcome = applyPeerEdit(host.text, op);
        return isSkipped(outcome) ? skip(op, outcome.skipped) : outcome;
    };
    const peerWrites = (op: PlannedOp) => {
        const outcome = peerEdit(op);
        if (outcome) host.peerWrite(outcome.text);
        return outcome;
    };
    const untilSent = async (count: () => number, before: number) => {
        await vi.waitFor(() => expect(count()).toBeGreaterThan(before), {
            timeout: STEP_TIMEOUT_MS,
        });
    };

    for (const [index, { crossing, local: localOp, peer: peerOp }] of steps.entries()) {
        const step = index + 1;
        const historyFrom = host.history.length;
        let mine: ReturnType<typeof local>;
        let theirs: ReturnType<typeof peerEdit>;
        if (crossing === "apart") {
            mine = local(localOp, step);
            await settle(step);
            theirs = peerWrites(peerOp);
        } else if (crossing === "syncCrossesPush") {
            const release = host.holdPageWrites();
            const sentBefore = syncsSent;
            mine = local(localOp, step);
            if (mine) await untilSent(() => syncsSent, sentBefore);
            theirs = peerEdit(peerOp);
            if (theirs) {
                const imported = imports.importOf(theirs.text, IMPORT_TIMEOUT_MS);
                host.peerWrite(theirs.text);
                await imported;
            }
            release();
        } else if (crossing === "pushCrossesSync") {
            const release = host.holdPushes();
            theirs = peerWrites(peerOp);
            const handledBefore = host.syncs.length;
            mine = local(localOp, step);
            if (mine) await untilSent(() => host.syncs.length, handledBefore);
            release();
        } else {
            mine = local(localOp, step);
            theirs = peerWrites(peerOp);
            await host.saveFlush();
        }
        await settle(step);
        // Where they cross, the peer's write reaches the document first and the local edit is merged onto it.
        const order =
            crossing === "apart" ? [mine?.effect, theirs?.effect] : [theirs?.effect, mine?.effect];
        for (const effect of order) if (effect) landed.push({ effect, historyFrom });
        if (mine) localLandings.push({ ...mine, historyFrom, crossedBy: theirs?.effect });
    }
    restorePost();

    const canvas = await exportOf(webview);
    // A step's peer write ends in an import, which clears the undo history:
    // this edit gives the undo-all below something to undo. The document never gets it.
    host.holdPageWrites();
    const closing = local(
        {
            tag: "L_undo",
            actor: 0,
            kind: "rename",
            target: modelGraph(canvas).nodes[0]?.id ?? "",
            dy: 0,
        },
        steps.length + 1,
    );
    const beforeUndo = await exportOf(webview);
    const commandStack = surface.get<CommandStack>("commandStack");
    let undone = 0;
    for (; commandStack.canUndo() && undone < 100; undone++) commandStack.undo();
    const afterUndo = await exportOf(webview);
    // A patch keeps the steps the peer's change does not touch, so an edit from before it may be undone too.
    const undoableFrom = imports.undoableFrom;
    const sinceLastImport = [...localLandings, ...(closing ? [closing] : [])].filter(
        (landing) => landing.importsBefore >= undoableFrom,
    );
    const undoReverts = unexplained(
        changedFacts(elementFacts(beforeUndo) ?? new Map(), elementFacts(afterUndo) ?? new Map()),
        sinceLastImport.map((landing) => landing.effect),
    );
    // A drop of the last step opens its notice only after the fold's delay.
    await pause(NOTICE_DELAY_MS);
    webview.dispose();
    return {
        host,
        imports,
        canvas,
        landed,
        localLandings,
        skipped,
        unsettled,
        undone,
        undoReverts,
    };
}

describe("peer writes crossing local edits, step by step", () => {
    afterEach(() => {
        WebviewUnderTest.disposeLive();
    });

    it.for(SEEDS)(
        "keeps or names every local edit and places every edit in its element, seed %i",
        { timeout: 120_000 },
        async (seed) => {
            const startedAt = performance.now();
            const opened = await ourSerialization(C7_ORDER_PROCESS_XML);
            const graph = modelGraph(opened);
            const steps = planSteps({ seed, graph, people: PEOPLE });
            const run = await playSteps(seed, opened, steps);
            const { host, canvas } = run;
            const final = host.text;

            const history = await judgedHistory(host.history, async (play) => {
                const player = await WebviewUnderTest.boot(bootstrap, {
                    xml: opened,
                    readyTimeoutMs: READY_TIMEOUT_MS,
                });
                try {
                    return await play(player.surface);
                } finally {
                    player.dispose();
                }
            });
            const verdict = judgePlacement(
                opened,
                final,
                run.landed,
                history,
                host.pageWrites.map((write) => write.content),
            );
            const localVerdicts = verdict.ops.filter((op) => op.effect.edit.actor === 0);
            const losses = localVerdicts
                .filter((op) => op.verdict === "lost")
                .map((op) => {
                    const crossedBy = run.localLandings.find(
                        (landing) => landing.effect === op.effect,
                    )?.crossedBy;
                    return {
                        tag: op.effect.edit.tag,
                        kind: op.effect.edit.kind,
                        relation: crossedBy ? relationOf(op.effect, crossedBy, graph) : "different",
                        visibility: visibilityOf(op.effect, host.droppedWrites, host.notices),
                        crossedBy: crossedBy && `${crossedBy.edit.kind} ${crossedBy.edit.target}`,
                    };
                });
            const drift = driftBetween(final, canvas);
            const countOf = <T>(items: readonly T[], keep: (item: T) => boolean) =>
                items.filter(keep).length;
            const counts: CrossingCounts = {
                made: localVerdicts.length,
                kept: countOf(localVerdicts, (op) => isKept(op.verdict)),
                superseded: countOf(localVerdicts, (op) => op.verdict === "superseded"),
                lost: losses.length,
                sameLost: countOf(losses, (loss) => loss.relation === "same"),
                adjacentLost: countOf(losses, (loss) => loss.relation === "adjacent"),
                differentLost: countOf(losses, (loss) => loss.relation === "different"),
                silentLost: countOf(losses, (loss) => loss.visibility === "silent"),
                coveredLost: countOf(losses, (loss) => loss.visibility === "covered"),
                peerLost: countOf(
                    verdict.ops,
                    (op) => op.effect.edit.actor !== 0 && op.verdict === "lost",
                ),
                partial: countOf(verdict.ops, (op) => op.verdict === "partial"),
                phantom: verdict.phantom.length,
                canvasDrift: drift.length,
                importErrors: countOf(run.imports.records, (record) => record.error !== undefined),
                pageErrors: host.loggedErrors.length,
                undoRevertsPeer: run.undoReverts.length,
                crossings:
                    countOf(host.history, (version) => version.cause === "mergedWrite") +
                    host.droppedWrites.length,
            };
            const summary = {
                seed,
                digest: scheduleDigest(steps),
                steps: steps.length,
                durationS: Number(((performance.now() - startedAt) / 1000).toFixed(1)),
                counts,
                violations: criteriaViolations(counts),
                losses,
                partial: verdict.ops
                    .filter((op) => op.verdict === "partial")
                    .map((op) => ({ tag: op.effect.edit.tag, failed: op.failed })),
                derived: verdict.ops
                    .filter((op) => op.verdict === "derived")
                    .map((op) => op.effect.edit.tag),
                phantom: verdict.phantom,
                canvasDrift: drift,
                undoReverts: run.undoReverts,
                unsettled: run.unsettled,
                skipped: run.skipped,
                drops: host.droppedWrites.map(
                    (write) => `${write.via}/${write.reason}/${write.admission}`,
                ),
                imports: run.imports.records.length,
                importsClearingUndo: run.imports.undoClears,
                undone: run.undone,
            };
            console.log(`PEER_STEPS_RESULT ${JSON.stringify(summary)}`);

            expect(criteriaViolations(counts)).toEqual([]);
            expect(run.undone).toBeGreaterThan(0);
            expect(run.unsettled).toEqual([]);
            expect(counts.crossings).toBeGreaterThanOrEqual(8);
        },
    );
});
