import { describe, expect, it } from "vitest";

import { type LocalInputLoss, localInputLossWarning } from "./localInputLoss";

const REIMPORTED = "the diagram was re-imported before it was applied";
const FAILED = "the re-import failed";

describe("localInputLossWarning", () => {
    it.each<{ name: string; loss: LocalInputLoss; warning: string }>([
        {
            name: "a value typed into a panel field",
            loss: {
                kind: "panelInput",
                elementId: "Task_ShipOrder",
                field: "name",
                text: "Dispatch order",
                reason: "imported",
            },
            warning: `Dropped "Dispatch order" typed into the name field of Task_ShipOrder: ${REIMPORTED}`,
        },
        {
            name: "panel input of an unknown field",
            loss: {
                kind: "panelInput",
                elementId: "Task_ShipOrder",
                text: "Dispatch order",
                reason: "imported",
            },
            warning: `Dropped "Dispatch order" typed into the properties panel of Task_ShipOrder: ${REIMPORTED}`,
        },
        {
            name: "panel input of no known element",
            loss: {
                kind: "panelInput",
                field: "name",
                text: "Dispatch order",
                reason: "imported",
            },
            warning: `Dropped "Dispatch order" typed into the name field: ${REIMPORTED}`,
        },
        {
            name: "panel input that is no text",
            loss: {
                kind: "panelInput",
                elementId: "Task_ShipOrder",
                field: "priority",
                reason: "imported",
            },
            warning: `Dropped input typed into the priority field of Task_ShipOrder: ${REIMPORTED}`,
        },
        {
            name: "a value of exactly 80 characters, kept whole",
            loss: {
                kind: "panelInput",
                elementId: "Task_1",
                field: "name",
                text: "y".repeat(80),
                reason: "imported",
            },
            warning: `Dropped "${"y".repeat(80)}" typed into the name field of Task_1: ${REIMPORTED}`,
        },
        {
            name: "a move of a removed shape",
            loss: {
                kind: "gesture",
                drag: "shape.move",
                elementId: "Task_ShipOrder",
                reason: "gone",
            },
            warning:
                "Ended your move of Task_ShipOrder: the re-imported diagram no longer has Task_ShipOrder",
        },
        {
            name: "a connection from a removed shape",
            loss: { kind: "gesture", drag: "connect", elementId: "Task_1", reason: "gone" },
            warning:
                "Ended your connection from Task_1: the re-imported diagram no longer has Task_1",
        },
        {
            name: "a resize of a removed shape",
            loss: { kind: "gesture", drag: "resize", elementId: "Note_1", reason: "gone" },
            warning: "Ended your resize of Note_1: the re-imported diagram no longer has Note_1",
        },
        {
            name: "a bendpoint move on a flow a peer changed",
            loss: {
                kind: "gesture",
                drag: "bendpoint.move",
                elementId: "Flow_1",
                reason: "changed",
            },
            warning: "Ended your bendpoint move on Flow_1: the re-imported diagram changed Flow_1",
        },
        {
            name: "a segment move on a removed flow",
            loss: {
                kind: "gesture",
                drag: "connectionSegment.move",
                elementId: "Flow_1",
                reason: "gone",
            },
            warning:
                "Ended your segment move on Flow_1: the re-imported diagram no longer has Flow_1",
        },
        {
            name: "an append to a removed shape",
            loss: { kind: "gesture", drag: "create", elementId: "Task_1", reason: "gone" },
            warning: "Ended your append to Task_1: the re-imported diagram no longer has Task_1",
        },
        {
            name: "a drag no rule knows",
            loss: { kind: "gesture", drag: "plugin.drag", reason: "unknownDrag" },
            warning: 'Ended your "plugin.drag" drag: the diagram was re-imported while it ran',
        },
        {
            name: "a known drag of an element whose drag has no name",
            loss: { kind: "gesture", drag: "plugin.drag", elementId: "Task_1", reason: "gone" },
            warning:
                'Ended your "plugin.drag" drag of Task_1: the re-imported diagram no longer has Task_1',
        },
        {
            name: "panel input dropped by a re-import that failed",
            loss: {
                kind: "panelInput",
                elementId: "Task_ShipOrder",
                field: "name",
                text: "Dispatch order",
                reason: "failed",
            },
            warning: `Dropped "Dispatch order" typed into the name field of Task_ShipOrder: ${FAILED}`,
        },
        {
            name: "panel input of an element a peer removed",
            loss: {
                kind: "panelInput",
                elementId: "Task_ShipOrder",
                field: "name",
                text: "Dispatch order",
                reason: "gone",
            },
            warning:
                'Dropped "Dispatch order" typed into the name field of Task_ShipOrder: the re-imported diagram no longer has Task_ShipOrder',
        },
        {
            name: "panel input of a field a peer changed",
            loss: {
                kind: "panelInput",
                elementId: "Task_ShipOrder",
                field: "name",
                text: "Dispatch order",
                reason: "changed",
            },
            warning:
                'Dropped "Dispatch order" typed into the name field of Task_ShipOrder: the re-imported diagram changed that field',
        },
        {
            name: "a move held across a re-import that failed",
            loss: { kind: "gesture", drag: "shape.move", elementId: "Task_1", reason: "failed" },
            warning: `Ended your move of Task_1: ${FAILED}`,
        },
        {
            name: "a space tool drag held across a re-import that failed",
            loss: { kind: "gesture", drag: "spaceTool", reason: "failed" },
            warning: `Ended your "spaceTool" drag: ${FAILED}`,
        },
        {
            name: "a label typed on an element a peer renamed",
            loss: {
                kind: "labelEdit",
                elementId: "Task_CheckOrder",
                text: "Approve order",
                reason: "changed",
            },
            warning:
                'Dropped "Approve order" typed into the label of Task_CheckOrder: the re-imported diagram changed that label',
        },
        {
            name: "a label typed on a removed element",
            loss: {
                kind: "labelEdit",
                elementId: "Task_CheckOrder",
                text: "Approve order",
                reason: "gone",
            },
            warning:
                'Dropped "Approve order" typed into the label of Task_CheckOrder: the re-imported diagram no longer has Task_CheckOrder',
        },
        {
            name: "a label typed when the re-import failed",
            loss: {
                kind: "labelEdit",
                elementId: "Task_CheckOrder",
                text: "Approve order",
                reason: "failed",
            },
            warning: `Dropped "Approve order" typed into the label of Task_CheckOrder: ${FAILED}`,
        },
    ])("names what was dropped for $name", ({ loss, warning }) => {
        expect(localInputLossWarning(loss)).toBe(warning);
    });

    it("takes no element loss without its element", () => {
        // @ts-expect-error A gone element is named in the warning.
        const gone: LocalInputLoss = { kind: "gesture", drag: "spaceTool", reason: "gone" };
        // @ts-expect-error A changed element is named in the warning.
        const changed: LocalInputLoss = { kind: "gesture", drag: "create", reason: "changed" };

        expect([gone, changed]).toHaveLength(2);
    });

    it("cuts a long value and puts a multi-line value on one line", () => {
        const script = `print("first")\n${"x".repeat(100)}`;

        const warning = localInputLossWarning({
            kind: "panelInput",
            elementId: "Task_ShipOrder",
            field: "scriptValue",
            text: script,
            reason: "imported",
        });

        expect(warning).toBe(
            `Dropped "print("first") ${"x".repeat(64)}…" typed into the scriptValue field of Task_ShipOrder: ${REIMPORTED}`,
        );
    });
});
