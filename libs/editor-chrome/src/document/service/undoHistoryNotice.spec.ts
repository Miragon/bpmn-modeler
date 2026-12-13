import { describe, expect, it } from "vitest";

import { undoHistoryResetText } from "../domain/undoHistoryReset";
import type { UndoHistoryMemory } from "../port/undoHistoryHint";
import { UndoHistoryNotice } from "./undoHistoryNotice";

const DISCARDING_IMPORT = { hadHistoryBefore: true, importCompleted: true, hasHistoryAfter: false };

function setup(pageBeforeHadHistory = false) {
    const shown: string[] = [];
    const remembered: boolean[] = [];
    const memory: UndoHistoryMemory = {
        hadHistory: () => pageBeforeHadHistory,
        remember: (hasHistory) => remembered.push(hasHistory),
    };
    const notice = new UndoHistoryNotice({ show: (text) => shown.push(text) }, memory);
    return { notice, shown, remembered };
}

describe("UndoHistoryNotice", () => {
    it("shows the hint at the first step after an import discarded the history, once", () => {
        const { notice, shown } = setup();

        notice.hostTextImported(DISCARDING_IMPORT);
        notice.historyStepRequested(false);
        notice.historyStepRequested(false);

        expect(shown).toEqual([undoHistoryResetText("outsideChange")]);
    });

    it("shows nothing while a step can be taken", () => {
        const { notice, shown } = setup();

        notice.hostTextImported(DISCARDING_IMPORT);
        notice.historyStepRequested(true);

        expect(shown).toEqual([]);
    });

    it("tells a page its host rebuilt why the history the page before had is gone", () => {
        const { notice, shown, remembered } = setup(true);

        notice.historyStepRequested(false);

        expect(shown).toEqual([undoHistoryResetText("pageReloaded")]);
        // The next rebuild has nothing more to tell.
        expect(remembered).toEqual([false]);
    });

    it("remembers each change of whether the page has a history, once", () => {
        const { notice, remembered } = setup();

        notice.historyChanged(true);
        notice.historyChanged(true);
        notice.hostTextImported(DISCARDING_IMPORT);
        notice.historyChanged(false);

        expect(remembered).toEqual([true, false]);
    });

    describe("with the host's own-edit history", () => {
        it("shows nothing for the import of a step the host took", () => {
            const { notice, shown } = setup();

            notice.hostFileArrived(true);
            notice.hostTextImported(DISCARDING_IMPORT);
            notice.historyStepRequested(false);

            expect(shown).toEqual([]);
        });

        it("forgets the rebuilt page's hint once the host took a step", () => {
            const { notice, shown } = setup(true);

            notice.hostFileArrived(true);
            notice.historyStepRequested(false);

            expect(shown).toEqual([]);
        });

        it("shows the host's cause when the host found no step, once", () => {
            const { notice, shown } = setup(true);

            notice.ownHistoryStepAnswered("editorClosed");
            notice.ownHistoryStepAnswered(undefined);
            notice.historyStepRequested(false);

            expect(shown).toEqual([undoHistoryResetText("editorClosed")]);
        });

        it("shows the page's own cause when the host found no step and owes nothing", () => {
            const { notice, shown } = setup(true);

            notice.ownHistoryStepAnswered(undefined);

            expect(shown).toEqual([undoHistoryResetText("pageReloaded")]);
        });

        it("shows nothing when neither owes a word", () => {
            const { notice, shown } = setup();

            notice.ownHistoryStepAnswered(undefined);

            expect(shown).toEqual([]);
        });
    });
});
