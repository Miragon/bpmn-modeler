import { describe, expect, it } from "vitest";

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
    historyKept: false,
};

describe("UndoHistoryReset", () => {
    it("owes nothing at the start", () => {
        expect(UndoHistoryReset.nothingToTell.stepRequested(false).tells).toBeUndefined();
    });

    it.each([
        { case: "an import that discarded steps", facts: discardingImport, owes: true },
        {
            case: "an import with no steps before",
            facts: {
                hadHistoryBefore: false,
                importCompleted: true,
                hasHistoryAfter: false,
                historyKept: false,
            },
            owes: false,
        },
        {
            case: "a rejected import that kept the steps",
            facts: {
                hadHistoryBefore: true,
                importCompleted: false,
                hasHistoryAfter: true,
                historyKept: false,
            },
            owes: false,
        },
        {
            case: "an import that threw after it cleared the steps",
            facts: {
                hadHistoryBefore: true,
                importCompleted: false,
                hasHistoryAfter: false,
                historyKept: false,
            },
            owes: true,
        },
        {
            case: "a completed import a carried gesture left a step after",
            facts: {
                hadHistoryBefore: true,
                importCompleted: true,
                hasHistoryAfter: true,
                historyKept: false,
            },
            owes: true,
        },
        {
            case: "a patch that kept every step",
            facts: {
                hadHistoryBefore: true,
                importCompleted: true,
                hasHistoryAfter: true,
                historyKept: true,
            },
            owes: false,
        },
        {
            case: "a patch that dropped a step and kept another",
            facts: {
                hadHistoryBefore: true,
                importCompleted: true,
                hasHistoryAfter: true,
                historyKept: false,
            },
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
                historyKept: false,
            });

        expect(reset.stepRequested(false).tells).toBe("outsideChange");
    });

    it.each([
        { hadHistory: true, tells: "pageRebuilt" },
        { hadHistory: false, tells: undefined },
    ])(
        "a page its host rebuilt owes the hint when the page before had history: $hadHistory",
        ({ hadHistory, tells }) => {
            expect(UndoHistoryReset.afterPageReload(hadHistory).stepRequested(false).tells).toBe(
                tells,
            );
        },
    );

    it.each([
        { reopenedWithoutHistory: true, tells: "pageRebuilt" },
        { reopenedWithoutHistory: false, tells: undefined },
    ])(
        "a page reopened after its editor closed owes the hint when that editor held history: $reopenedWithoutHistory",
        ({ reopenedWithoutHistory, tells }) => {
            const reset = UndoHistoryReset.nothingToTell.afterEditorOpened(reopenedWithoutHistory);

            expect(reset.stepRequested(false).tells).toBe(tells);
        },
    );

    it("keeps the hint a reopened page owes across its first import", () => {
        const reset = UndoHistoryReset.nothingToTell.afterEditorOpened(true).afterHostImport({
            hadHistoryBefore: false,
            importCompleted: true,
            hasHistoryAfter: false,
            historyKept: false,
        });

        expect(reset.stepRequested(false).tells).toBe("pageRebuilt");
    });

    it("keeps what a reloaded page owes when the closed editor held no history", () => {
        const reset = UndoHistoryReset.afterPageReload(true).afterEditorOpened(false);

        expect(reset.stepRequested(false).tells).toBe("pageRebuilt");
    });

    it("says the editor was closed or reloaded", () => {
        expect(undoHistoryResetText("pageRebuilt")).toBe(
            "Undo history was reset when this editor was closed or reloaded.",
        );
    });

    it("names the newest reset when two are owed", () => {
        const reset = UndoHistoryReset.afterPageReload(true).afterHostImport(discardingImport);

        expect(reset.stepRequested(false).tells).toBe("outsideChange");
    });
});

describe("the undo history hint's texts", () => {
    it.each(["outsideChange", "pageRebuilt"] as const)("has its own text for %s", (cause) => {
        expect(UNDO_HISTORY_RESET_KEYS).toContain(undoHistoryResetText(cause));
    });

    it("lists each text once", () => {
        expect(new Set(UNDO_HISTORY_RESET_KEYS).size).toBe(UNDO_HISTORY_RESET_KEYS.length);
        expect(UNDO_HISTORY_RESET_KEYS).toHaveLength(2);
    });
});
