import { describe, expect, it } from "vitest";

import {
    type HostUndoHistoryResetCause,
    UNDO_HISTORY_RESET_CAUSES,
} from "@miragon/bpmn-modeler-shared";

import {
    type HostImportFacts,
    UNDO_HISTORY_RESET_KEYS,
    UndoHistoryReset,
    type UndoHistoryResetCause,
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

describe("UndoHistoryReset with the host's own-edit history", () => {
    const reloaded = UndoHistoryReset.afterPageReload(true);

    it("owes nothing for the import of a step the host took, though it cleared the page's steps", () => {
        const reset = UndoHistoryReset.nothingToTell
            .hostFileArrived(true)
            .afterHostImport(discardingImport);

        expect(reset.stepRequested(false).tells).toBeUndefined();
    });

    it("owes the hint for a later import again", () => {
        const reset = UndoHistoryReset.nothingToTell
            .hostFileArrived(true)
            .afterHostImport(discardingImport)
            .hostFileArrived(false)
            .afterHostImport(discardingImport);

        expect(reset.stepRequested(false).tells).toBe("outsideChange");
    });

    it("skips only the one import of the step's text", () => {
        const reset = UndoHistoryReset.nothingToTell
            .hostFileArrived(true)
            .afterHostImport(discardingImport)
            .afterHostImport(discardingImport);

        expect(reset.stepRequested(false).tells).toBe("outsideChange");
    });

    it("owes the hint when a host text folded the step's text into its own import", () => {
        const reset = UndoHistoryReset.nothingToTell
            .hostFileArrived(true)
            .hostFileArrived(false)
            .afterHostImport(discardingImport);

        expect(reset.stepRequested(false).tells).toBe("outsideChange");
    });

    it("owes no hint for an ordinary host text that arrives", () => {
        expect(
            UndoHistoryReset.nothingToTell.hostFileArrived(false).stepRequested(false).tells,
        ).toBeUndefined();
    });

    it.each([
        { case: "a rebuilt page", reset: reloaded },
        {
            case: "an outside change",
            reset: UndoHistoryReset.nothingToTell.afterHostImport(discardingImport),
        },
    ])("a step the host took clears what $case owed: the history was not lost", ({ reset }) => {
        expect(reset.hostFileArrived(true).stepRequested(false).tells).toBeUndefined();
    });

    it.each<{
        case: string;
        reset: UndoHistoryReset;
        hostTells: HostUndoHistoryResetCause | undefined;
        tells: UndoHistoryResetCause | undefined;
    }>([
        {
            case: "the host's closed editor before the page's rebuild",
            reset: reloaded,
            hostTells: "editorClosed",
            tells: "editorClosed",
        },
        {
            case: "the host's outside change before the page's rebuild",
            reset: reloaded,
            hostTells: "outsideChange",
            tells: "outsideChange",
        },
        {
            case: "the page's rebuild when the host owes nothing",
            reset: reloaded,
            hostTells: undefined,
            tells: "pageReloaded",
        },
        {
            case: "nothing when neither owes",
            reset: UndoHistoryReset.nothingToTell,
            hostTells: undefined,
            tells: undefined,
        },
    ])("a host that found no step tells $case", ({ reset, hostTells, tells }) => {
        expect(reset.hostAnswered(hostTells).tells).toBe(tells);
    });

    it("tells once: after the host's answer neither owes", () => {
        const answered = reloaded.hostAnswered("editorClosed").next;

        expect(answered.stepRequested(false).tells).toBeUndefined();
        expect(answered.hostAnswered(undefined).tells).toBeUndefined();
    });

    it("still skips the import of a step the host took after an answer", () => {
        const reset = UndoHistoryReset.nothingToTell
            .hostFileArrived(true)
            .hostAnswered(undefined)
            .next.afterHostImport(discardingImport);

        expect(reset.stepRequested(false).tells).toBeUndefined();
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
