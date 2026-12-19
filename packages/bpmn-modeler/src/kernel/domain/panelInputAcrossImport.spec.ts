import { describe, expect, it } from "vitest";

import {
    type FocusedPanelField,
    type HeldPanelField,
    type HeldPanelInput,
    heldPanelField,
    panelFocusAcrossImport,
    type PanelInputAcrossImport,
    panelInputAcrossImport,
    type ReimportedPanelField,
} from "./panelInputAcrossImport";

const HELD: HeldPanelInput = {
    elementId: "Task_ShipOrder",
    field: "name",
    startText: "Ship order",
    typedText: "Dispatch order",
    droppedText: "Dispatch order",
    selection: { start: 8, end: 8 },
};

function lost(reason: "imported" | "failed" | "gone" | "changed", text = "Dispatch order") {
    return {
        kind: "drop",
        loss: { kind: "panelInput", elementId: "Task_ShipOrder", field: "name", text, reason },
    } as const;
}

describe("panelInputAcrossImport", () => {
    it.each<{
        name: string;
        held?: Partial<HeldPanelInput>;
        reimported: ReimportedPanelField;
        expected: PanelInputAcrossImport;
    }>([
        {
            name: "puts the typed text back with its caret when the field came back as it started",
            reimported: { kind: "found", text: "Ship order" },
            expected: { kind: "putBack", text: "Dispatch order", selection: { start: 8, end: 8 } },
        },
        {
            name: "keeps a selection inside the typed text",
            held: { selection: { start: 2, end: 9 } },
            reimported: { kind: "found", text: "Ship order" },
            expected: { kind: "putBack", text: "Dispatch order", selection: { start: 2, end: 9 } },
        },
        {
            name: "clamps a selection past the typed text",
            held: { selection: { start: 40, end: 50 } },
            reimported: { kind: "found", text: "Ship order" },
            expected: {
                kind: "putBack",
                text: "Dispatch order",
                selection: { start: 14, end: 14 },
            },
        },
        {
            name: "puts the caret at the end when none was read",
            held: { selection: undefined },
            reimported: { kind: "found", text: "Ship order" },
            expected: {
                kind: "putBack",
                text: "Dispatch order",
                selection: { start: 14, end: 14 },
            },
        },
        {
            name: "keeps a trailing space the user typed",
            held: { typedText: "Dispatch order ", droppedText: "Dispatch order " },
            reimported: { kind: "found", text: "Ship order" },
            expected: { kind: "putBack", text: "Dispatch order ", selection: { start: 8, end: 8 } },
        },
        {
            name: "lets the peer win when it changed the same field",
            reimported: { kind: "found", text: "Send order" },
            expected: lost("changed"),
        },
        {
            name: "drops nothing worth a word when the peer wrote what the user typed",
            reimported: { kind: "found", text: "Dispatch order" },
            expected: { kind: "drop" },
        },
        {
            name: "drops nothing worth a word when the user typed the field back to its start",
            held: { typedText: "Ship order", droppedText: "Ship order" },
            reimported: { kind: "found", text: "Ship order" },
            expected: { kind: "drop" },
        },
        {
            name: "names the dropped call's value, not the field's text",
            held: { typedText: "shipOrderX", droppedText: "=shipOrderX", startText: "shipOrder" },
            reimported: { kind: "found", text: "peerJob" },
            expected: lost("changed", "=shipOrderX"),
        },
        {
            name: "drops the input when the element is gone",
            reimported: { kind: "gone" },
            expected: lost("gone"),
        },
        {
            name: "drops the input as changed when the element came back without the field",
            reimported: { kind: "fieldGone" },
            expected: lost("changed"),
        },
        {
            name: "drops the input when the field could not be read back",
            reimported: { kind: "unreadable" },
            expected: lost("imported"),
        },
        {
            name: "drops the input when the re-import failed",
            reimported: { kind: "failed" },
            expected: lost("failed"),
        },
        {
            name: "cannot tell a peer's change without the field's start text",
            held: { startText: undefined },
            reimported: { kind: "found", text: "Ship order" },
            expected: lost("imported"),
        },
    ])("$name", ({ held, reimported, expected }) => {
        expect(panelInputAcrossImport({ ...HELD, ...held }, reimported)).toEqual(expected);
    });
});

describe("panelFocusAcrossImport", () => {
    it("puts the focus back with the caret where it was", () => {
        expect(
            panelFocusAcrossImport({ start: 3, end: 5 }, { kind: "found", text: "Ship order" }),
        ).toEqual({ kind: "focus", selection: { start: 3, end: 5 } });
    });

    it("clamps the caret to a shorter text the peer wrote", () => {
        expect(
            panelFocusAcrossImport({ start: 8, end: 10 }, { kind: "found", text: "Ship" }),
        ).toEqual({ kind: "focus", selection: { start: 4, end: 4 } });
    });

    it.each<ReimportedPanelField>([
        { kind: "gone" },
        { kind: "fieldGone" },
        { kind: "unreadable" },
        { kind: "failed" },
    ])("leaves the focus where it is when the field is $kind", (reimported) => {
        expect(panelFocusAcrossImport({ start: 0, end: 0 }, reimported)).toEqual({
            kind: "none",
        });
    });
});

describe("heldPanelField", () => {
    const focused: FocusedPanelField = {
        elementId: "Task_ShipOrder",
        fieldId: "name",
        text: "Dispatch order",
        selection: { start: 8, end: 8 },
        inPopup: false,
    };
    const typed = {
        origin: { elementId: "Task_ShipOrder", fieldId: "name", startText: "Ship order" },
        text: "Dispatch order",
    };
    const other = { origin: { elementId: "Task_1", fieldId: "priority" }, text: "5" };
    const earlier: HeldPanelField = {
        elementId: "Task_CheckOrder",
        field: "documentation",
        selection: { start: 0, end: 0 },
        inPopup: false,
    };

    it("holds the focused field with its last dropped call and drops the other fields' calls", () => {
        expect(heldPanelField(focused, [typed, other])).toEqual({
            held: {
                elementId: "Task_ShipOrder",
                field: "name",
                selection: { start: 8, end: 8 },
                inPopup: false,
                input: { ...HELD },
            },
            superseded: undefined,
            others: [other],
        });
    });

    it("lets the field focused now supersede one still waiting from an earlier import", () => {
        expect(heldPanelField(focused, [typed], earlier)).toMatchObject({
            held: { elementId: "Task_ShipOrder", field: "name" },
            superseded: earlier,
            others: [],
        });
    });

    it("carries the earlier field over when no field has the focus", () => {
        expect(heldPanelField(undefined, [other], earlier)).toEqual({
            held: earlier,
            others: [other],
        });
    });
});
