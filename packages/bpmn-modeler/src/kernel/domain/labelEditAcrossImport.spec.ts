import { describe, expect, it } from "vitest";

import {
    type HeldLabelEdit,
    type LabelEditAcrossImport,
    labelEditAcrossImport,
    type ReimportedLabel,
} from "./labelEditAcrossImport";

const HELD: HeldLabelEdit = {
    elementId: "Task_CheckOrder",
    startText: "Check order",
    typedText: "Approve order ",
    caret: { start: 7, end: 7 },
};

describe("labelEditAcrossImport", () => {
    it.each<{
        name: string;
        held?: Partial<HeldLabelEdit>;
        reimported: ReimportedLabel;
        expected: LabelEditAcrossImport;
    }>([
        {
            name: "reopens with the typed text and caret when the label came back unchanged",
            reimported: { kind: "found", label: "Check order" },
            expected: { kind: "reopen", text: "Approve order ", caret: { start: 7, end: 7 } },
        },
        {
            name: "keeps a selection inside the typed text",
            held: { caret: { start: 2, end: 9 } },
            reimported: { kind: "found", label: "Check order" },
            expected: { kind: "reopen", text: "Approve order ", caret: { start: 2, end: 9 } },
        },
        {
            name: "puts the caret at the end when none was read",
            held: { caret: undefined },
            reimported: { kind: "found", label: "Check order" },
            expected: { kind: "reopen", text: "Approve order ", caret: { start: 14, end: 14 } },
        },
        {
            name: "clamps a caret past the typed text to its end",
            held: { caret: { start: 20, end: 30 } },
            reimported: { kind: "found", label: "Check order" },
            expected: { kind: "reopen", text: "Approve order ", caret: { start: 14, end: 14 } },
        },
        {
            name: "drops the typed text when the peer changed that label: the peer wins",
            reimported: { kind: "found", label: "Verify order" },
            expected: {
                kind: "drop",
                loss: {
                    kind: "labelEdit",
                    elementId: "Task_CheckOrder",
                    text: "Approve order",
                    reason: "changed",
                },
            },
        },
        {
            name: "drops the typed text when the peer cleared that label",
            reimported: { kind: "found", label: "" },
            expected: {
                kind: "drop",
                loss: {
                    kind: "labelEdit",
                    elementId: "Task_CheckOrder",
                    text: "Approve order",
                    reason: "changed",
                },
            },
        },
        {
            name: "reports nothing lost when the user and the peer both cleared that label",
            held: { typedText: " " },
            reimported: { kind: "found", label: "" },
            expected: { kind: "drop" },
        },
        {
            name: "drops the typed text when the element is gone",
            reimported: { kind: "gone" },
            expected: {
                kind: "drop",
                loss: {
                    kind: "labelEdit",
                    elementId: "Task_CheckOrder",
                    text: "Approve order",
                    reason: "gone",
                },
            },
        },
        {
            name: "drops the typed text when the import failed after it cleared the diagram",
            reimported: { kind: "failed" },
            expected: {
                kind: "drop",
                loss: {
                    kind: "labelEdit",
                    elementId: "Task_CheckOrder",
                    text: "Approve order",
                    reason: "failed",
                },
            },
        },
        {
            name: "reports nothing lost when the editor held only the label it opened with",
            held: { typedText: "Check order " },
            reimported: { kind: "gone" },
            expected: { kind: "drop" },
        },
        {
            name: "reports nothing lost when the peer wrote the text the user typed",
            held: { typedText: "Verify order" },
            reimported: { kind: "found", label: "Verify order" },
            expected: { kind: "drop" },
        },
    ])("$name", ({ held, reimported, expected }) => {
        expect(labelEditAcrossImport({ ...HELD, ...held }, reimported)).toEqual(expected);
    });
});
