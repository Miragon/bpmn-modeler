import { describe, expect, it } from "vitest";

import { UNDO_HISTORY_RESET_CAUSES } from "@miragon/bpmn-modeler-shared";

import {
    type HostImportFacts,
    UNDO_HISTORY_RESET_KEYS,
    UndoHistoryReset,
    undoHistoryResetText,
} from "./undoHistoryReset";

const discardingImport: HostImportFacts = {
    hadHistoryBefore: true,
    importCompleted: true,
    hasHistoryAfter: false,
};

describe("UndoHistoryReset", () => {
    it("owes nothing at the start", () => {
        expect(UndoHistoryReset.nothingToTell.stepRequested(false).tells).toBeUndefined();
    });

    it.each([
        { case: "an import that discarded steps", facts: discardingImport, owes: true },
        {
            case: "an import with no steps before",
            facts: { hadHistoryBefore: false, importCompleted: true, hasHistoryAfter: false },
            owes: false,
        },
        {
            case: "a rejected import that kept the steps",
            facts: { hadHistoryBefore: true, importCompleted: false, hasHistoryAfter: true },
            owes: false,
        },
        {
            case: "an import that threw after it cleared the steps",
            facts: { hadHistoryBefore: true, importCompleted: false, hasHistoryAfter: false },
            owes: true,
        },
        {
            case: "a completed import a carried gesture left a step after",
            facts: { hadHistoryBefore: true, importCompleted: true, hasHistoryAfter: true },
            owes: true,
        },
    ])("after $case owes the hint: $owes", ({ facts, owes }) => {
        const reset = UndoHistoryReset.nothingToTell.afterHostImport(facts);

        expect(reset.stepRequested(false).tells).toBe(owes ? "outsideChange" : undefined);
    });

    it("tells nothing while a step can be taken, and keeps what it owes", () => {
        const reset = UndoHistoryReset.nothingToTell.afterHostImport(discardingImport);

        const taken = reset.stepRequested(true);

        expect(taken.tells).toBeUndefined();
        expect(taken.next.stepRequested(false).tells).toBe("outsideChange");
    });

    it("tells once per reset", () => {
        const first = UndoHistoryReset.nothingToTell
            .afterHostImport(discardingImport)
            .stepRequested(false);

        expect(first.tells).toBe("outsideChange");
        expect(first.next.stepRequested(false).tells).toBeUndefined();
        expect(first.next.afterHostImport(discardingImport).stepRequested(false).tells).toBe(
            "outsideChange",
        );
    });

    it("keeps what it owes across an import that discards nothing", () => {
        const reset = UndoHistoryReset.nothingToTell
            .afterHostImport(discardingImport)
            .afterHostImport({
                hadHistoryBefore: false,
                importCompleted: true,
                hasHistoryAfter: false,
            });

        expect(reset.stepRequested(false).tells).toBe("outsideChange");
    });

    it.each([
        { hadHistory: true, tells: "pageReloaded" },
        { hadHistory: false, tells: undefined },
    ])(
        "a page its host rebuilt owes the hint when the page before had history: $hadHistory",
        ({ hadHistory, tells }) => {
            expect(UndoHistoryReset.afterPageReload(hadHistory).stepRequested(false).tells).toBe(
                tells,
            );
        },
    );

    it("names the newest reset when two are owed", () => {
        const reset = UndoHistoryReset.afterPageReload(true).afterHostImport(discardingImport);

        expect(reset.stepRequested(false).tells).toBe("outsideChange");
    });
});

describe("the undo history hint's texts", () => {
    it.each(UNDO_HISTORY_RESET_CAUSES)("has its own text for %s", (cause) => {
        expect(UNDO_HISTORY_RESET_KEYS).toContain(undoHistoryResetText(cause));
    });

    it("says that a closed editor took the history with it", () => {
        expect(undoHistoryResetText("editorClosed")).toBe(
            "Undo history was reset when this editor was closed.",
        );
    });

    it("lists each text once", () => {
        expect(new Set(UNDO_HISTORY_RESET_KEYS).size).toBe(UNDO_HISTORY_RESET_KEYS.length);
        expect(UNDO_HISTORY_RESET_KEYS).toHaveLength(UNDO_HISTORY_RESET_CAUSES.length);
    });
});
