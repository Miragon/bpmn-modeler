import { describe, expect, it } from "vitest";

import { ClosedEditorHistories } from "./closedEditorHistories";

const FILE = "file:///work/order.bpmn";
const OTHER = "file:///work/invoice.bpmn";

type Step = "open" | "edit" | "close";

function after(steps: readonly Step[], histories = new ClosedEditorHistories()) {
    for (const step of steps) {
        if (step === "open") histories.opened(FILE);
        if (step === "edit") histories.edited(FILE);
        if (step === "close") histories.closed(FILE);
    }
    return histories;
}

describe("ClosedEditorHistories", () => {
    it.each<{ case: string; steps: Step[]; reopened: boolean }>([
        { case: "a first open", steps: ["open"], reopened: false },
        {
            case: "an open after a close without an edit",
            steps: ["open", "close", "open"],
            reopened: false,
        },
        {
            case: "an open after a close with an edit",
            steps: ["open", "edit", "close", "open"],
            reopened: true,
        },
        {
            case: "an open after an edited editor was reopened and closed unedited",
            steps: ["open", "edit", "close", "open", "close", "open"],
            reopened: true,
        },
        { case: "the editor that held the edit", steps: ["open", "edit"], reopened: false },
        {
            case: "an editor whose history closed, while it is still open",
            steps: ["open", "edit", "close", "open", "edit"],
            reopened: true,
        },
    ])(
        "tells whether $case started after an edited editor closed: $reopened",
        ({ steps, reopened }) => {
            expect(after(steps).reopenedWithoutHistory(FILE)).toBe(reopened);
        },
    );

    it("tells nothing of a closed editor", () => {
        expect(after(["open", "edit", "close", "open", "close"]).reopenedWithoutHistory(FILE)).toBe(
            false,
        );
    });

    it("keeps each document apart", () => {
        const histories = after(["open", "edit", "close"]);

        histories.opened(OTHER);

        expect(histories.reopenedWithoutHistory(OTHER)).toBe(false);
    });

    it("ignores an edit or a close of an editor it never saw open", () => {
        const histories = new ClosedEditorHistories();
        histories.edited(FILE);
        histories.closed(FILE);

        histories.opened(FILE);

        expect(histories.reopenedWithoutHistory(FILE)).toBe(false);
    });

    it("forgets the document closed longest ago past its capacity", () => {
        const histories = new ClosedEditorHistories(1);
        for (const file of [FILE, OTHER]) {
            histories.opened(file);
            histories.edited(file);
            histories.closed(file);
        }

        histories.opened(FILE);
        histories.opened(OTHER);

        expect(histories.reopenedWithoutHistory(FILE)).toBe(false);
        expect(histories.reopenedWithoutHistory(OTHER)).toBe(true);
    });

    it("counts a document closed again as the newest", () => {
        const histories = new ClosedEditorHistories(2);
        for (const file of [FILE, OTHER, FILE]) {
            histories.opened(file);
            histories.edited(file);
            histories.closed(file);
        }
        const third = "file:///work/third.bpmn";
        histories.opened(third);
        histories.edited(third);
        histories.closed(third);

        histories.opened(FILE);
        histories.opened(OTHER);

        expect(histories.reopenedWithoutHistory(FILE)).toBe(true);
        expect(histories.reopenedWithoutHistory(OTHER)).toBe(false);
    });
});
