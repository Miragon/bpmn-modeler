import { describe, expect, it } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { applyPeerEdit, type Edit, isSkipped } from "./crossingOps";
import { inLandingOrder } from "./landingOrder";
import { renameElement } from "./peerEdits";
import { judgePlacement } from "./placementOracle";

const OPENED = C7_ORDER_PROCESS_XML;

function edited(text: string, edit: Omit<Edit, "actor" | "dy"> & { actor?: number }) {
    const outcome = applyPeerEdit(text, { actor: 0, dy: 40, ...edit });
    if (isSkipped(outcome)) throw new Error(outcome.skipped);
    return outcome;
}

const append = edited(OPENED, { tag: "L1", kind: "append", target: "Task_CheckOrder" });
const remove = edited(append.text, { tag: "L2", kind: "remove", target: "Task_L1" });
const APPENDED = append.text;
const REMOVED = remove.text;
// A peer's write that crosses the edits, so the document moves on without them.
const crossed = (text: string) => renameElement(text, "Task_ShipOrder", "crossed");

/** The verdicts of an own append, made on the opened text, and the delete of it. */
function verdictsOf({
    texts,
    deletedAt,
    sent,
    remover = 0,
}: {
    /** The document's texts, the opened one first and the final one last. */
    texts: readonly string[];
    /** The first text the delete could reach. */
    deletedAt: number;
    sent: readonly string[];
    remover?: number;
}) {
    const history = texts.map((text) => ({ text }));
    const removal = { ...remove.effect, edit: { ...remove.effect.edit, actor: remover } };
    const landed = inLandingOrder(
        [
            { effect: removal, historyFrom: deletedAt, madeAt: 2 },
            { effect: append.effect, historyFrom: 1, madeAt: 1 },
        ],
        history,
    );
    return judgePlacement(OPENED, texts.at(-1) ?? "", landed, history, sent)
        .ops.map(({ effect, verdict }) => `${effect.edit.kind} ${verdict}`)
        .sort();
}

describe("a person's delete of the task they appended", () => {
    it("supersedes the append it was made after the document held", () => {
        expect(
            verdictsOf({
                texts: [OPENED, APPENDED, REMOVED],
                deletedAt: 2,
                sent: [APPENDED, REMOVED],
            }),
        ).toEqual(["append superseded", "remove kept"]);
    });

    it("supersedes the append still on its way when it was made", () => {
        expect(
            verdictsOf({
                texts: [OPENED, crossed(OPENED), crossed(APPENDED), crossed(REMOVED)],
                deletedAt: 1,
                sent: [APPENDED, REMOVED],
            }),
        ).toEqual(["append superseded", "remove kept"]);
    });

    it("is lost where the task stays, though made while the append was on its way", () => {
        expect(
            verdictsOf({
                texts: [OPENED, crossed(OPENED), crossed(APPENDED)],
                deletedAt: 1,
                sent: [APPENDED, REMOVED],
            }),
        ).toEqual(["append kept", "remove lost"]);
    });

    it("is lost where the task stays, made after the append landed", () => {
        expect(
            verdictsOf({
                texts: [OPENED, APPENDED, crossed(APPENDED)],
                deletedAt: 2,
                sent: [APPENDED, REMOVED],
            }),
        ).toEqual(["append kept", "remove lost"]);
    });

    it("withdraws an append no text the page sent ever carried", () => {
        expect(
            verdictsOf({
                texts: [OPENED, crossed(OPENED)],
                deletedAt: 1,
                sent: [OPENED],
            }),
        ).toEqual(["append superseded", "remove kept"]);
    });

    it("leaves an append lost that a sent text carried and the document never held", () => {
        expect(
            verdictsOf({
                texts: [OPENED, crossed(OPENED)],
                deletedAt: 1,
                sent: [APPENDED, REMOVED],
            }),
        ).toEqual(["append lost", "remove kept"]);
    });

    it("leaves an append lost that a sent text carried in part", () => {
        expect(
            verdictsOf({
                texts: [OPENED, crossed(OPENED)],
                deletedAt: 1,
                sent: [renameElement(APPENDED, "Task_L1", "renamed since")],
            }),
        ).toEqual(["append lost", "remove kept"]);
    });

    it("withdraws no other person's append", () => {
        expect(
            verdictsOf({
                texts: [OPENED, crossed(OPENED)],
                deletedAt: 1,
                sent: [OPENED],
                remover: 1,
            }),
        ).toEqual(["append lost", "remove kept"]);
    });
});

describe("an edit the same person made again", () => {
    // An import may have dropped the first from the page, so only the delete of an own append excuses one.
    it.each(["rename", "documentation", "move"] as const)(
        "leaves a %s lost that the document never held",
        (kind) => {
            const [first, second] = ["L1", "L2"].map((tag) =>
                edited(OPENED, { tag, kind, target: "Task_CheckOrder" }),
            );
            const again = kind === "move" ? edited(first.text, second.effect.edit) : second;
            const texts = [OPENED, again.text];
            const history = texts.map((text) => ({ text }));
            const landed = inLandingOrder(
                [first, again].map(({ effect }, at) => ({ effect, historyFrom: 1, madeAt: at })),
                history,
            );

            expect(
                judgePlacement(OPENED, again.text, landed, history, [again.text]).ops.map(
                    ({ verdict }) => verdict,
                ),
            ).toEqual(["kept", "lost"]);
        },
    );
});

describe("inLandingOrder", () => {
    it("orders edits by the text that first held them, one that never did last", () => {
        const [first, second, never] = ["P1_1", "P2_1", "P3_1"].map((tag, at) =>
            edited(OPENED, {
                tag,
                actor: at + 1,
                kind: "rename",
                target: ["Task_CheckOrder", "Task_ShipOrder", "StartEvent_OrderReceived"][at],
            }),
        );
        const both = edited(first.text, second.effect.edit);
        const history = [OPENED, first.text, both.text].map((text) => ({ text }));

        expect(
            inLandingOrder(
                [never, second, first].map(({ effect }, at) => ({
                    effect,
                    historyFrom: 0,
                    madeAt: at,
                })),
                history,
            ).map(({ effect }) => effect.edit.tag),
        ).toEqual(["P1_1", "P2_1", "P3_1"]);
    });
});
