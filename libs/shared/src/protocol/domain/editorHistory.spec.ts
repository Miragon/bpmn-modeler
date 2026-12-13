import { describe, expect, it } from "vitest";

import {
    isEditorHistoryStep,
    isHistoryMove,
    readHistoryMoves,
    type ReportedHistoryMoves,
    reportsHistoryMoves,
} from "./editorHistory";
import { SyncDocumentCommand } from "./messages";
import {
    BpmnFileQuery,
    EditorHistoryStepQuery,
    OwnHistoryStepUnavailableQuery,
    TakeOwnHistoryStepCommand,
} from "./modeler";

describe("the editor's history steps", () => {
    it.each([
        ["undo", true],
        ["redo", true],
        ["copy", false],
        ["Undo", false],
    ])("reads %s as a step: %s", (value, step) => {
        expect(isEditorHistoryStep(value)).toBe(step);
    });

    it("asks the page for one step", () => {
        expect(new EditorHistoryStepQuery("redo")).toMatchObject({
            type: "EditorHistoryStepQuery",
            step: "redo",
        });
    });
});

describe("the moves of a page's command stack", () => {
    it.each<[unknown, boolean]>([
        ["execute", true],
        ["undo", true],
        ["redo", true],
        ["clear", false],
        ["Execute", false],
        [1, false],
        [undefined, false],
    ])("reads %s as a move: %s", (value, move) => {
        expect(isHistoryMove(value)).toBe(move);
    });

    it.each<[string, unknown, ReportedHistoryMoves]>([
        ["a list of moves", ["execute", "undo", "redo"], ["execute", "undo", "redo"]],
        ["an empty list", [], []],
        ["no list as no moves", undefined, []],
        ["null as no moves", null, []],
        [
            "a list with an unknown move as unreadable, as a whole",
            ["execute", "clear"],
            "unreadable",
        ],
        ["a text as unreadable", "execute", "unreadable"],
    ])("reads %s", (_case, value, moves) => {
        expect(readHistoryMoves(value)).toEqual(moves);
    });

    it.each<[string, ReportedHistoryMoves, boolean]>([
        ["moves", ["execute"], true],
        ["unreadable moves", "unreadable", true],
        ["no moves", [], false],
    ])("reports %s: %s", (_case, moves, reported) => {
        expect(reportsHistoryMoves(moves)).toBe(reported);
    });

    it("sends the moves with the text they made", () => {
        const sync = new SyncDocumentCommand("<x/>", 3, ["undo", "execute"]);

        expect(sync).toMatchObject({ content: "<x/>", documentRevision: 3 });
        expect(sync.historyMoves).toEqual(["undo", "execute"]);
    });

    it.each<[string, SyncDocumentCommand]>([
        ["no moves", new SyncDocumentCommand("<x/>", 3)],
        ["an empty list", new SyncDocumentCommand("<x/>", 3, [])],
    ])("leaves the wire as it was with %s", (_case, sync) => {
        expect(JSON.parse(JSON.stringify(sync))).toEqual({
            type: "SyncDocumentCommand",
            content: "<x/>",
            documentRevision: 3,
        });
    });
});

describe("the host's own-edit history", () => {
    it("asks the host for one step of it", () => {
        expect(new TakeOwnHistoryStepCommand("undo")).toMatchObject({
            type: "TakeOwnHistoryStepCommand",
            step: "undo",
        });
    });

    it.each([undefined, "outsideChange", "editorClosed"] as const)(
        "answers that it holds no step, telling %s",
        (tells) => {
            expect(new OwnHistoryStepUnavailableQuery("redo", tells)).toMatchObject({
                type: "OwnHistoryStepUnavailableQuery",
                step: "redo",
                tells,
            });
        },
    );

    it("offers the history and flags a text that is one of its steps", () => {
        const query = new BpmnFileQuery("<x/>", "c8", "modeler", 2, {
            ownHistory: true,
            ownHistoryStep: true,
        });

        expect(query).toMatchObject({ ownHistory: true, ownHistoryStep: true });
    });

    it("leaves the file's wire as it was without the history", () => {
        expect(Object.keys(JSON.parse(JSON.stringify(new BpmnFileQuery("<x/>", "c8"))))).toEqual([
            "type",
            "content",
            "engine",
            "viewerMode",
            "documentRevision",
        ]);
    });
});
