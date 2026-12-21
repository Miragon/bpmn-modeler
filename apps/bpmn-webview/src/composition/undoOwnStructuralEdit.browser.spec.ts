import { afterEach, describe, expect, it, vi } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    applyLocalEdit,
    applyPeerEdit,
    type Edit,
    type Expectation,
    holds,
    isSkipped,
} from "../testing/crossingOps";
import { mulberry32, type OpKind } from "../testing/crossingSchedule";
import { changedFacts, elementFacts } from "../testing/modelFacts";
import { peerWrites } from "../testing/peerChange";
import { unexplained } from "../testing/placementOracle";
import { SYNC_WAIT } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * Undo never reverts a peer's change (C9), on the edits the crossing
 * simulation rarely undoes: one own structural edit, one peer change after it,
 * then an undo of all the page can undo. bpmn-js gives a replaced or deleted
 * element's flows back in another order, which is no change of a peer's.
 */

interface Saver {
    saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
}

interface CommandStack {
    canUndo(): boolean;
    undo(): void;
}

const BRANCHING = "Task_CheckOrder";
const FAR = "EndEvent_OrderShipped";

function peerEdited(text: string, tag: string, kind: OpKind, target: string) {
    const outcome = applyPeerEdit(text, { tag, actor: 1, kind, target, dy: -40 });
    if (isSkipped(outcome)) throw new Error(outcome.skipped);
    return outcome;
}

// A task with three outgoing flows: with one there is no order to lose.
const OPENED = ["A", "B"].reduce(
    (text, tag) => peerEdited(text, tag, "append", BRANCHING).text,
    C7_ORDER_PROCESS_XML,
);

const OWN_EDITS = [
    ["replace", BRANCHING],
    ["append", BRANCHING],
    ["remove", "Task_A"],
] as const;

/** `keepsUndo` where the page patches the change in and it does not touch the own edit. */
const PEER_CHANGES = [
    { change: "nothing", edit: undefined, keepsUndo: true },
    { change: "a rename far away", edit: ["rename", FAR], keepsUndo: true },
    { change: "a documentation far away", edit: ["documentation", FAR], keepsUndo: true },
    { change: "a documentation of its element", edit: ["documentation", BRANCHING] },
    { change: "an append to its element", edit: ["append", BRANCHING] },
    { change: "an append far away", edit: ["append", "Task_ShipOrder"] },
] as const satisfies ReadonlyArray<{
    change: string;
    edit: readonly [OpKind, string] | undefined;
    keepsUndo?: boolean;
}>;

const CASES = OWN_EDITS.flatMap(([kind, target]) =>
    PEER_CHANGES.map((peer) => ({ keepsUndo: false, ...peer, kind, target })),
);

const factsOf = (xml: string) => {
    const facts = elementFacts(xml);
    if (!facts) throw new Error("The text does not parse");
    return facts;
};

describe("undo of an own structural edit after a peer's change", () => {
    afterEach(() => {
        WebviewUnderTest.disposeLive();
    });

    it.for(CASES)(
        "$kind, then $change: reverts the own edit only",
        async ({ kind, target, edit: peerEdit, keepsUndo }) => {
            const webview = await WebviewUnderTest.boot(bootstrap, { xml: OPENED });
            const { host, surface } = webview;
            const exported = async () =>
                (await surface.get<Saver>("bpmnjs").saveXML({ format: true })).xml ?? "";
            const edit: Edit = { tag: "L1", actor: 0, kind, target, dy: 40 };
            const own = applyLocalEdit(surface, edit, mulberry32(3));
            if (isSkipped(own)) throw new Error(own.skipped);
            await vi.waitFor(() => {
                expect(host.syncs.map((sync) => sync.outcome)).toContain("accepted");
                expect(host.hasMessagesInFlight()).toBe(false);
            }, SYNC_WAIT);
            let peerFacts: readonly Expectation[] = [];
            if (peerEdit) {
                const peer = peerEdited(host.text, "P1_2", peerEdit[0], peerEdit[1]);
                peerFacts = peer.effect.expects;
                await peerWrites(webview, peer.text);
            }

            const before = factsOf(await exported());
            const commandStack = surface.get<CommandStack>("commandStack");
            let undone = 0;
            for (; commandStack.canUndo(); undone++) commandStack.undo();
            const after = factsOf(await exported());

            if (keepsUndo) expect(undone).toBeGreaterThan(0);
            expect(unexplained(changedFacts(before, after), [own])).toEqual([]);
            expect(peerFacts.filter((expectation) => !holds(after, expectation))).toEqual([]);
            expect(webview.unhandledPageErrors()).toEqual([]);
        },
    );
});
