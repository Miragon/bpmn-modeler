import { describe, expect, it } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { applyPeerEdit, type Edit, isSkipped, type OpEffect } from "./crossingOps";
import type { DroppedWebviewWrite, HostNotice } from "./emulatedExtensionHost";
import { modelGraph } from "./modelGraph";
import { renameElement } from "./peerEdits";
import { driftBetween, judgePlacement, relationOf, visibilityOf } from "./placementOracle";

const OPENED = C7_ORDER_PROCESS_XML;
const GRAPH = modelGraph(OPENED);

function edited(text: string, edit: Omit<Edit, "actor" | "dy"> & { dy?: number }) {
    const outcome = applyPeerEdit(text, { actor: 1, dy: -40, ...edit });
    if (isSkipped(outcome)) throw new Error(outcome.skipped);
    return outcome;
}

const inOrder = (...effects: OpEffect[]) => effects.map((effect) => ({ effect, historyFrom: 0 }));
const verdicts = (final: string, landed: readonly OpEffect[]) =>
    judgePlacement(OPENED, final, inOrder(...landed), [final]).ops.map((op) => op.verdict);

describe("judgePlacement", () => {
    const rename = edited(OPENED, { tag: "L1", kind: "rename", target: "Task_CheckOrder" });
    const move = edited(OPENED, { tag: "L2", kind: "move", target: "Task_CheckOrder" });

    it("keeps an edit whose facts the final text holds", () => {
        expect(verdicts(rename.text, [rename.effect])).toEqual(["kept"]);
    });

    it("loses an edit whose facts the final text lacks", () => {
        expect(verdicts(OPENED, [rename.effect])).toEqual(["lost"]);
    });

    it("counts an edit a later one overwrote as superseded where the document held it", () => {
        const later = edited(move.text, { tag: "P1_3", kind: "move", target: "Task_CheckOrder" });
        const judged = (history: string[]) =>
            judgePlacement(OPENED, later.text, inOrder(move.effect, later.effect), history).ops.map(
                (op) => op.verdict,
            );

        expect(judged([move.text, later.text])).toEqual(["superseded", "kept"]);
        expect(judged([later.text])).toEqual(["lost", "kept"]);
    });

    it("loses an edit a later one overwrote where that one did not land either", () => {
        const later = edited(move.text, { tag: "P1_3", kind: "move", target: "Task_CheckOrder" });

        expect(
            judgePlacement(OPENED, OPENED, inOrder(move.effect, later.effect), [
                move.text,
                later.text,
                OPENED,
            ]).ops.map((op) => op.verdict),
        ).toEqual(["lost", "lost"]);
    });

    it("loses a name a later replace of its element did not write", () => {
        const replace = edited(OPENED, { tag: "P1_3", kind: "replace", target: "Task_CheckOrder" });

        expect(
            judgePlacement(OPENED, replace.text, inOrder(rename.effect, replace.effect), [
                rename.text,
                replace.text,
            ]).ops.map((op) => op.verdict),
        ).toEqual(["lost", "kept"]);
    });

    it("keeps an edit in part where only some of its facts landed", () => {
        const append = edited(OPENED, { tag: "L4", kind: "append", target: "Task_CheckOrder" });
        const unnamed = append.text.replace('name="[L4]"', 'name="other"');

        expect(verdicts(unnamed, [append.effect])).toEqual(["partial"]);
    });

    it("names a change in an element no edit made as a phantom", () => {
        const intoTwin = renameElement(OPENED, "Task_ShipOrder", "Ship order [L1]");

        expect(
            judgePlacement(OPENED, intoTwin, inOrder(rename.effect), [intoTwin]).phantom,
        ).toEqual([{ id: "Task_ShipOrder", fact: "attr:name" }]);
    });

    it("names a change moved into an element a replace changed too as a phantom", () => {
        const intoTwin = renameElement(OPENED, "Task_ShipOrder", "Ship order [L1]");
        const replace = edited(intoTwin, {
            tag: "P1_3",
            kind: "replace",
            target: "Task_ShipOrder",
        });

        expect(
            judgePlacement(OPENED, replace.text, inOrder(rename.effect, replace.effect), [
                replace.text,
            ]).phantom,
        ).toEqual([{ id: "Task_ShipOrder", fact: "attr:name" }]);
    });

    it("admits a route neither side drew where a move at one end met a bend of the flow", () => {
        const bend = edited(OPENED, {
            tag: "P1_5",
            kind: "waypoint",
            target: "Flow_ToCheck",
            dy: -30,
        });
        const both = edited(bend.text, { tag: "L5", kind: "move", target: "Task_CheckOrder" });

        expect(
            judgePlacement(OPENED, both.text, inOrder(bend.effect, both.effect), [both.text])
                .phantom,
        ).toEqual([]);
    });
});

describe("relationOf", () => {
    const effectOf = (edit: Omit<Edit, "actor" | "dy">) => edited(OPENED, edit).effect;

    it.each([
        ["same", "rename", "Task_CheckOrder", "rename", "Task_CheckOrder"],
        ["same", "move", "Task_CheckOrder", "waypoint", "Flow_ToShip"],
        ["adjacent", "rename", "Task_CheckOrder", "rename", "Task_ShipOrder"],
        ["adjacent", "documentation", "Task_CheckOrder", "rename", "Task_CheckOrder"],
        ["adjacent", "move", "EndEvent_OrderShipped", "rename", "EndEvent_OrderShipped"],
        ["different", "rename", "StartEvent_OrderReceived", "rename", "EndEvent_OrderShipped"],
        ["different", "rename", "StartEvent_OrderReceived", "move", "Task_ShipOrder"],
        ["different", "move", "Task_ShipOrder", "rename", "StartEvent_OrderReceived"],
    ] as const)("%s: %s %s against %s %s", (relation, kindA, targetA, kindB, targetB) => {
        expect(
            relationOf(
                effectOf({ tag: "L1", kind: kindA, target: targetA }),
                effectOf({ tag: "P1_1", kind: kindB, target: targetB }),
                GRAPH,
            ),
        ).toBe(relation);
    });
});

describe("visibilityOf", () => {
    const rename = edited(OPENED, { tag: "L1", kind: "rename", target: "Task_CheckOrder" });
    const drop = (
        content: string,
        admission: DroppedWebviewWrite["admission"],
    ): DroppedWebviewWrite => ({
        via: "sync",
        documentRevision: 0,
        content,
        hostText: OPENED,
        hostRevision: 1,
        reason: "sameLines",
        base: OPENED,
        admission,
    });

    const shown = (...writes: DroppedWebviewWrite[]): HostNotice[] => [
        { at: 0, losses: writes.map((write) => ({ via: "hostDrop", write })) },
    ];

    it("names a loss a shown notice holds", () => {
        const opened = drop(rename.text, "openWindow");
        const joined = drop(rename.text, "joinWindow");

        expect(visibilityOf(rename.effect, [opened], shown(opened))).toBe("named");
        expect(
            visibilityOf(
                rename.effect,
                [drop(rename.text, "coveredByOpenNotice"), joined],
                shown(drop(OPENED, "openWindow"), joined),
            ),
        ).toBe("named");
    });

    it("names a loss the page reported on the edit's element", () => {
        const notices: HostNotice[] = [
            {
                at: 0,
                losses: [
                    {
                        via: "pageLoss",
                        loss: {
                            edit: "gesture",
                            reason: "outsideChange",
                            elementId: "Task_CheckOrder",
                        },
                    },
                ],
            },
        ];

        expect(visibilityOf(rename.effect, [], notices)).toBe("named");
    });

    it("reads a drop into a window whose notice never showed as silent", () => {
        expect(visibilityOf(rename.effect, [drop(rename.text, "openWindow")], [])).toBe("silent");
    });

    it.each([
        ["covered", [drop(rename.text, "coveredByOpenNotice")]],
        ["silent", [drop(OPENED, "coveredByOpenNotice")]],
        ["silent", [{ ...drop(rename.text, "coveredByOpenNotice"), base: rename.text }]],
        ["silent", []],
    ] as const)("%s", (visibility, dropped) => {
        expect(visibilityOf(rename.effect, dropped, [])).toBe(visibility);
    });

    it("reads a shown drop of a write without the edit as silent", () => {
        const other = drop(OPENED, "openWindow");

        expect(visibilityOf(rename.effect, [other], shown(other))).toBe("silent");
    });
});

describe("driftBetween", () => {
    it("names the facts the canvas holds differently", () => {
        expect(driftBetween(OPENED, renameElement(OPENED, "Task_CheckOrder", "x"))).toEqual([
            "Task_CheckOrder attr:name",
        ]);
        expect(driftBetween(OPENED, OPENED)).toEqual([]);
    });
});
