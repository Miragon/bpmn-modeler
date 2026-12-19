import { describe, expect, it } from "vitest";

import { undoHistoryResetText } from "../domain/undoHistoryReset";
import type { UndoHistoryMemory } from "../port/undoHistoryHint";
import { UndoHistoryNotice } from "./undoHistoryNotice";

const DISCARDING_IMPORT = {
    hadHistoryBefore: true,
    importCompleted: true,
    hasHistoryAfter: false,
    historyKept: false,
};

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

        expect(shown).toEqual([undoHistoryResetText("pageRebuilt")]);
        // The next rebuild has nothing more to tell.
        expect(remembered).toEqual([false]);
    });

    it.each([
        { reopenedWithoutHistory: true, shown: [undoHistoryResetText("pageRebuilt")] },
        { reopenedWithoutHistory: false, shown: [] },
    ])(
        "tells a reopened page why the history its closed editor held is gone: $reopenedWithoutHistory",
        ({ reopenedWithoutHistory, shown: expected }) => {
            const { notice, shown } = setup();

            notice.editorOpened(reopenedWithoutHistory);
            notice.historyStepRequested(false);
            notice.historyStepRequested(false);

            expect(shown).toEqual(expected);
        },
    );

    it("remembers each change of whether the page has a history, once", () => {
        const { notice, remembered } = setup();

        notice.historyChanged(true);
        notice.historyChanged(true);
        notice.hostTextImported(DISCARDING_IMPORT);
        notice.historyChanged(false);

        expect(remembered).toEqual([true, false]);
    });
});
