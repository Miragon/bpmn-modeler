import { describe, expect, it } from "vitest";

import type { DroppedEdits } from "../../../../../libs/modeler-core/src/editorSession/domain/droppedEdit";
import { droppedEditNotice } from "../../../../../libs/modeler-core/src/editorSession/domain/droppedEditNotice";
import { noticeNamesEdit } from "./noticeNaming";

const EDIT = {
    elementId: "Task_ShipOrder",
    nameBefore: "Ship order",
    peersName: "Peer 3",
    typed: "Ours 3",
};

const shown = (drops: DroppedEdits) => droppedEditNotice("order.bpmn", drops).message;

const shipOrder = { elementId: "Task_ShipOrder", elementName: "Ship order" };
const orderReceived = { elementId: "StartEvent_OrderReceived", elementName: "Order received" };
const orderShipped = { elementId: "EndEvent_OrderShipped", elementName: "Order shipped" };

// The texts come from the core's own notice, so a rewording fails here.
describe("noticeNamesEdit", () => {
    it.each([
        [
            "one host edit, by the name before it",
            shown([{ cause: "staleRevision", refusedMerge: "sameLines", elements: [shipOrder] }]),
            EDIT,
            {
                namesElement: true,
                by: "nameBefore",
                namesTypedText: false,
                namesOtherElements: false,
            },
        ],
        [
            "several edits, in the file's element list",
            shown([
                { cause: "staleRevision", elements: [shipOrder] },
                { cause: "staleRevision", elements: [shipOrder] },
            ]),
            EDIT,
            {
                namesElement: true,
                by: "nameBefore",
                namesTypedText: false,
                namesOtherElements: false,
            },
        ],
        [
            "a mixed cause, which names nothing",
            shown([{ cause: "staleRevision", elements: [shipOrder] }, { cause: "writeRefused" }]),
            EDIT,
            { namesElement: false, by: null, namesTypedText: false, namesOtherElements: false },
        ],
        [
            "a label loss, with the element and the typed text",
            shown([
                {
                    cause: "staleRevision",
                    lost: { edit: "labelEdit", ...shipOrder, text: "Ours 3" },
                },
            ]),
            EDIT,
            {
                namesElement: true,
                by: "nameBefore",
                namesTypedText: true,
                namesOtherElements: false,
            },
        ],
        [
            "a long name the notice cuts",
            shown([
                {
                    cause: "staleRevision",
                    elements: [{ elementId: "Task_ShipOrder", elementName: "x".repeat(60) }],
                },
            ]),
            { ...EDIT, nameBefore: "x".repeat(60) },
            {
                namesElement: true,
                by: "nameBefore",
                namesTypedText: false,
                namesOtherElements: false,
            },
        ],
        [
            "an element with no name, by its id",
            shown([{ cause: "staleRevision", elements: [{ elementId: "Task_ShipOrder" }] }]),
            { ...EDIT, nameBefore: "" },
            { namesElement: true, by: "id", namesTypedText: false, namesOtherElements: false },
        ],
        [
            "a host edit that names elements not edited too",
            shown([
                {
                    cause: "staleRevision",
                    refusedMerge: "sameLines",
                    elements: [shipOrder, orderReceived, orderShipped],
                },
            ]),
            EDIT,
            {
                namesElement: true,
                by: "nameBefore",
                namesTypedText: false,
                namesOtherElements: true,
            },
        ],
        [
            "more elements than the notice lists",
            shown([
                {
                    cause: "staleRevision",
                    elements: [
                        shipOrder,
                        orderReceived,
                        orderShipped,
                        { elementId: "Task_CheckOrder", elementName: "Check order" },
                    ],
                },
            ]),
            EDIT,
            {
                namesElement: true,
                by: "nameBefore",
                namesTypedText: false,
                namesOtherElements: true,
            },
        ],
        [
            "a label loss that names the peer's name",
            shown([
                {
                    cause: "staleRevision",
                    lost: { edit: "labelEdit", elementId: "Task_ShipOrder", elementName: "Peer 3" },
                },
            ]),
            EDIT,
            {
                namesElement: true,
                by: "peersName",
                namesTypedText: false,
                namesOtherElements: false,
            },
        ],
    ] as const)("tells %s", (_name, text, edit, naming) => {
        expect(noticeNamesEdit(text, edit)).toEqual(naming);
    });

    it("does not take an id inside a longer id for the element", () => {
        expect(
            noticeNamesEdit("Your last edit of Task_ShipOrder_2 in order.bpmn was discarded.", {
                ...EDIT,
                nameBefore: "",
            }).namesElement,
        ).toBe(false);
    });
});
