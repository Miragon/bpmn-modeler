import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { generateLargeC7Model } from "../../../../scripts/perf/largeBpmnModel.mjs";
import {
    applyLocalEdit,
    applyPeerEdit,
    type Edit,
    isSkipped,
    type OpEffect,
} from "../testing/crossingOps";
import { mulberry32, type OpKind, planRun, type PlannedOp } from "../testing/crossingSchedule";
import { misplacedOffPlay } from "../testing/flowRoutes";
import { ImportLog } from "../testing/importLog";
import { inLandingOrder, type MadeOp } from "../testing/landingOrder";
import { modelGraph } from "../testing/modelGraph";
import { NOTICE_DELAY_MS } from "../testing/noticeFold";
import { driftBetween, judgePlacement, relationOf, visibilityOf } from "../testing/placementOracle";
import { crossedBy } from "../testing/runTiming";
import { SYNC_WAIT, untilQuiescent } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * One page write that crosses 20 to 40 of the peers' changes at once, as after
 * a `git pull` or a peer's reconnect. The timed crossing simulation only gets
 * there where its loop runs late; here the page's message is held instead.
 */

const SETTLE_TIMEOUT_MS = 15_000;

interface Saver {
    saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
}

const local = (tag: string, kind: OpKind, target: string): Edit => ({
    tag,
    actor: 0,
    kind,
    target,
    dy: 40,
});

/** `count` changes of three peers, none within reach of the elements of `away`. */
function peerOps(opened: string, count: number, away: readonly string[]): PlannedOp[] {
    const graph = modelGraph(opened);
    const near = new Set(
        away.flatMap((id) => {
            const around = [id, ...graph.neighbours(id)];
            return [...around, ...around.flatMap((other) => graph.neighbours(other))];
        }),
    );
    return planRun({
        seed: 7,
        graph,
        people: 4,
        durationMs: 600_000,
        localMeanMs: 600_000,
        peerMeanMs: 3_000,
    })
        .filter(({ actor, target, kind }) => actor !== 0 && kind !== "remove" && !near.has(target))
        .slice(0, count);
}

describe("one page write against many peer changes", () => {
    let opened: string;

    beforeAll(async () => {
        const webview = await WebviewUnderTest.boot(bootstrap, {
            xml: generateLargeC7Model({ rows: 4, perRow: 12 }).xml,
        });
        opened = (await webview.surface.get<Saver>("bpmnjs").saveXML({ format: true })).xml ?? "";
        webview.dispose();
    });

    afterEach(() => {
        WebviewUnderTest.disposeLive();
    });

    /** The page makes `edits` in one sync, which reaches the host after every change of `peerEdits`. */
    async function crossed(edits: readonly Edit[], peerEdits: readonly PlannedOp[]) {
        const webview = await WebviewUnderTest.boot(bootstrap, { xml: opened });
        const { host, surface } = webview;
        const imports = new ImportLog(surface, host);
        const release = host.holdPageWrites();
        const made: MadeOp[] = edits.map((edit, at) => {
            const effect = applyLocalEdit(surface, edit, mulberry32(at + 1));
            if (isSkipped(effect)) throw new Error(effect.skipped);
            return { effect, historyFrom: 1, madeAt: at };
        });
        await vi.waitFor(() => expect(host.hasMessagesInFlight()).toBe(true), SYNC_WAIT);
        const peers: Array<{ effect: OpEffect; revision: number; at: number }> = [];
        for (const op of peerEdits) {
            const outcome = applyPeerEdit(host.text, op);
            if (isSkipped(outcome)) throw new Error(outcome.skipped);
            made.push({
                effect: outcome.effect,
                historyFrom: host.history.length,
                madeAt: made.length,
            });
            host.peerWrite(outcome.text);
            peers.push({ effect: outcome.effect, revision: host.revision, at: performance.now() });
        }
        release();
        const { settled } = await untilQuiescent(
            webview,
            () => imports.representedRevision,
            SETTLE_TIMEOUT_MS,
        );
        const canvas = (await surface.get<Saver>("bpmnjs").saveXML({ format: true })).xml ?? "";
        const { ops, phantom } = judgePlacement(
            opened,
            host.text,
            inLandingOrder(made, host.history),
            host.history,
            host.pageWrites.map((write) => write.content),
        );
        const [own, others] = [true, false].map((ofThePage) =>
            ops.filter(({ effect }) => (effect.edit.actor === 0) === ofThePage),
        );
        expect(settled).toBe(true);
        expect(crossedBy(host.pageWrites[0], peers)).toHaveLength(peerEdits.length);
        expect(phantom).toEqual([]);
        expect(driftBetween(host.text, canvas)).toEqual([]);
        expect(webview.unhandledPageErrors()).toEqual([]);
        // A peer's later change of one element may replace an earlier one, but none is lost.
        expect(others.filter(({ verdict }) => !["kept", "superseded"].includes(verdict))).toEqual(
            [],
        );
        return { host, own, peers };
    }

    it.for([
        ["rename", "user_0_4", 20],
        ["move", "svc_1_3", 40],
        ["documentation", "gw_2_5", 30],
        ["waypoint", "f_1_6", 30],
        ["replace", "user_3_4", 40],
        ["append", "svc_2_7", 40],
    ] as const)("keeps a %s of %s crossed by %i changes", async ([kind, target, count]) => {
        const { host, own } = await crossed(
            [local("L1", kind, target)],
            peerOps(opened, count, [target]),
        );

        expect(host.pageWrites[0].outcome).toBe("merged");
        expect(own.map(({ verdict }) => verdict)).toEqual(["kept"]);
        const merged = host.history.find(({ cause }) => cause === "mergedWrite");
        if (!merged?.sides) throw new Error("The host merged nothing");
        expect(misplacedOffPlay(merged.sides, merged.text, undefined)).toEqual([]);
    });

    it("drops only the edit of an element a peer renamed too, with a notice that names it", async () => {
        const clashing = local("L1", "rename", "user_0_4");
        const others = [
            local("L2", "documentation", "gw_2_5"),
            local("L3", "rename", "end_3"),
            local("L4", "append", "svc_1_3"),
        ];
        const rename: PlannedOp = { ...clashing, tag: "P1_99", actor: 1, kind: "rename" };
        const { host, own, peers } = await crossed(
            [clashing, ...others],
            [
                ...peerOps(
                    opened,
                    23,
                    [clashing, ...others].map(({ target }) => target),
                ),
                rename,
            ],
        );
        const graph = modelGraph(opened);
        await vi.waitFor(() => expect(host.notices).toHaveLength(1), {
            timeout: 2 * NOTICE_DELAY_MS,
        });

        expect(host.pageWrites[0].outcome).toBe("merged");
        expect(host.droppedWrites.map(({ reason }) => reason)).toEqual(["sameLines"]);
        expect(
            own
                .map(({ effect, verdict }) => ({
                    tag: effect.edit.tag,
                    verdict,
                    clashes: peers.some(
                        (peer) => relationOf(effect, peer.effect, graph) === "same",
                    ),
                    visibility: visibilityOf(effect, host.droppedWrites, host.notices),
                }))
                // Judged in landing order, a lost edit last.
                .sort((a, b) => a.tag.localeCompare(b.tag)),
        ).toEqual(
            ["L1", "L2", "L3", "L4"].map((tag) => ({
                tag,
                verdict: tag === "L1" ? "lost" : "kept",
                clashes: tag === "L1",
                visibility: tag === "L1" ? "named" : "silent",
            })),
        );
    });
});
