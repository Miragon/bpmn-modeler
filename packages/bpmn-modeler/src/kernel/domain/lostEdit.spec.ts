import { describe, expect, it } from "vitest";

import { type LocalInputLoss, localInputLossWarning } from "./localInputLoss";
import {
    lostElementOf,
    lostInputReport,
    type LostEditReport,
    shownElementName,
    stoppedCommandReport,
} from "./lostEdit";
import { stoppedCommandWarning } from "./stoppedCommand";

describe("shownElementName", () => {
    it.each<{ name: string; businessObject: unknown; shown: string | undefined }>([
        { name: "a name", businessObject: { name: "Check order" }, shown: "Check order" },
        {
            name: "a name with spaces around it",
            businessObject: { name: "  Ship  " },
            shown: "Ship",
        },
        {
            name: "an annotation's text",
            businessObject: { text: "Ask the warehouse" },
            shown: "Ask the warehouse",
        },
        { name: "a name before a text", businessObject: { name: "A", text: "B" }, shown: "A" },
        { name: "an empty name", businessObject: { name: "" }, shown: undefined },
        { name: "a blank name and a text", businessObject: { name: "  ", text: "B" }, shown: "B" },
        { name: "a name that is no string", businessObject: { name: 42 }, shown: undefined },
        { name: "no business object", businessObject: undefined, shown: undefined },
        { name: "a null business object", businessObject: null, shown: undefined },
        { name: "no object", businessObject: "Task_1", shown: undefined },
    ])("reads $name", ({ businessObject, shown }) => {
        expect(shownElementName(businessObject)).toBe(shown);
    });
});

describe("lostInputReport", () => {
    it.each<{ name: string; loss: LocalInputLoss; report: Omit<LostEditReport, "warning"> }>([
        {
            name: "a label a peer changed",
            loss: { kind: "labelEdit", elementId: "Task_1", text: "Ship it", reason: "changed" },
            report: {
                edit: "labelEdit",
                reason: "outsideChange",
                elementId: "Task_1",
                elementName: "Check order",
                text: "Ship it",
            },
        },
        {
            name: "a label of a removed element",
            loss: { kind: "labelEdit", elementId: "Task_1", text: "Ship it", reason: "gone" },
            report: {
                edit: "labelEdit",
                reason: "outsideChange",
                elementId: "Task_1",
                elementName: "Check order",
                text: "Ship it",
            },
        },
        {
            name: "a label when the re-import failed",
            loss: { kind: "labelEdit", elementId: "Task_1", text: "Ship it", reason: "failed" },
            report: {
                edit: "labelEdit",
                reason: "importFailed",
                elementId: "Task_1",
                elementName: "Check order",
                text: "Ship it",
            },
        },
        ...(["imported", "gone", "changed"] as const).map((reason) => ({
            name: `panel input dropped as ${reason}`,
            loss: {
                kind: "panelInput",
                elementId: "Task_1",
                field: "name",
                text: "Approve",
                reason,
            } as const,
            report: {
                edit: "panelInput",
                reason: "outsideChange",
                elementId: "Task_1",
                elementName: "Check order",
                text: "Approve",
            } as const,
        })),
        {
            name: "panel input when the re-import failed",
            loss: {
                kind: "panelInput",
                elementId: "Task_1",
                field: "name",
                text: "Approve",
                reason: "failed",
            },
            report: {
                edit: "panelInput",
                reason: "importFailed",
                elementId: "Task_1",
                elementName: "Check order",
                text: "Approve",
            },
        },
        {
            name: "panel input that is no text",
            loss: {
                kind: "panelInput",
                elementId: "Task_1",
                field: "priority",
                reason: "imported",
            },
            report: {
                edit: "panelInput",
                reason: "outsideChange",
                elementId: "Task_1",
                elementName: "Check order",
            },
        },
        ...(["gone", "changed"] as const).map((reason) => ({
            name: `a drag whose element is ${reason}`,
            loss: { kind: "gesture", drag: "shape.move", elementId: "Task_1", reason } as const,
            report: {
                edit: "gesture",
                reason: "outsideChange",
                elementId: "Task_1",
                elementName: "Check order",
            } as const,
        })),
        {
            name: "a drag when the re-import failed",
            loss: { kind: "gesture", drag: "shape.move", elementId: "Task_1", reason: "failed" },
            report: {
                edit: "gesture",
                reason: "importFailed",
                elementId: "Task_1",
                elementName: "Check order",
            },
        },
    ])(
        "reports $name with the element's name before the import and its line",
        ({ loss, report }) => {
            expect(lostInputReport(loss, { before: "Check order", after: "Verify order" })).toEqual(
                {
                    ...report,
                    warning: localInputLossWarning(loss),
                },
            );
        },
    );

    it("reports a drag no rule knows without an element", () => {
        const loss: LocalInputLoss = {
            kind: "gesture",
            drag: "custom.drag",
            reason: "unknownDrag",
        };

        expect(lostInputReport(loss, {})).toEqual({
            warning: localInputLossWarning(loss),
            edit: "gesture",
            reason: "outsideChange",
        });
    });

    it.each<{ name: string; names: { before?: string; after?: string }; elementName?: string }>([
        {
            name: "the name after the import when it had none before",
            names: { after: "Verify order" },
            elementName: "Verify order",
        },
        { name: "no name when it had none", names: {}, elementName: undefined },
    ])("reports $name", ({ names, elementName }) => {
        const report = lostInputReport(
            { kind: "labelEdit", elementId: "Task_1", text: "Ship it", reason: "changed" },
            names,
        );

        expect(report.elementName).toBe(elementName);
        expect(Object.hasOwn(report, "elementName")).toBe(elementName !== undefined);
    });
});

describe("stoppedCommandReport", () => {
    it("reports a stopped command with its element and its line", () => {
        const stopped = { call: "execute", command: "shape.move", reason: "no parent" } as const;

        expect(
            stoppedCommandReport(stopped, { elementId: "Task_1", elementName: "Check order" }),
        ).toEqual({
            warning: stoppedCommandWarning(stopped),
            edit: "command",
            reason: "commandFailed",
            elementId: "Task_1",
            elementName: "Check order",
        });
    });

    it("reports a stopped command whose element is not known", () => {
        const stopped = { call: "undo", command: "elements.move", reason: "x" } as const;

        expect(stoppedCommandReport(stopped, {})).toEqual({
            warning: stoppedCommandWarning(stopped),
            edit: "command",
            reason: "commandFailed",
        });
    });
});

describe("lostElementOf", () => {
    it.each<{ name: string; element: Parameters<typeof lostElementOf>[0]; lost: object }>([
        {
            name: "a shape by its business object's id and name",
            element: { id: "Task_1", businessObject: { id: "Task_1", name: "Check order" } },
            lost: { elementId: "Task_1", elementName: "Check order" },
        },
        {
            name: "an external label by its element's id",
            element: { id: "Task_1_label", businessObject: { id: "Task_1", name: "Check order" } },
            lost: { elementId: "Task_1", elementName: "Check order" },
        },
        {
            name: "an unnamed element by its id",
            element: { id: "Flow_1", businessObject: { id: "Flow_1" } },
            lost: { elementId: "Flow_1" },
        },
        {
            name: "an element without a business object",
            element: { id: "root" },
            lost: { elementId: "root" },
        },
        { name: "no element", element: undefined, lost: {} },
    ])("names $name", ({ element, lost }) => {
        // Strict: a key left undefined would reach the host as a present key.
        expect(lostElementOf(element)).toStrictEqual(lost);
    });
});
