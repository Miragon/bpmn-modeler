import { describe, expect, it } from "vitest";

import { HostOwnHistory } from "./hostOwnHistory";

/** Three own edits, as `T0 → A → B`, with the page at B. */
function editedTwice(): HostOwnHistory {
    const history = HostOwnHistory.startedAt("T0");
    history.pageSynced("A", ["execute"]);
    history.pageSynced("B", ["execute"]);
    return history;
}

function stepThrough(history: HostOwnHistory, text: string, step: "undo" | "redo") {
    const target = history.requestStep(step, text);
    if (target.kind === "write") history.stepWritten(target.toIndex);
    return target;
}

describe("HostOwnHistory, the core's own-edit history as the test kit plays it", () => {
    it("steps back through own texts and forward again", () => {
        const history = editedTwice();

        expect(stepThrough(history, "B", "undo")).toMatchObject({ text: "A" });
        expect(stepThrough(history, "A", "undo")).toMatchObject({ text: "T0" });
        expect(stepThrough(history, "T0", "undo")).toEqual({ kind: "nothing" });
        expect(stepThrough(history, "T0", "redo")).toMatchObject({ text: "A" });
    });

    it("places a page undo where the page's stack is, so the next undo goes below it", () => {
        const history = editedTwice();

        history.pageSynced("A'", ["undo"]);

        expect(stepThrough(history, "A'", "undo")).toMatchObject({ text: "T0" });
        expect(stepThrough(history, "T0", "redo")).toMatchObject({ text: "A'" });
        expect(stepThrough(history, "A'", "redo")).toMatchObject({ text: "B" });
    });

    it("drops the redo tail at an execute", () => {
        const history = editedTwice();
        history.pageSynced("A", ["undo"]);

        history.pageSynced("C", ["execute"]);

        expect(stepThrough(history, "C", "redo")).toEqual({ kind: "nothing" });
        expect(stepThrough(history, "C", "undo")).toMatchObject({ text: "A" });
    });

    it("writes nothing over a change it did not see, and tells why once", () => {
        const history = editedTwice();

        expect(history.requestStep("undo", "peer")).toEqual({
            kind: "nothing",
            tells: "outsideChange",
        });
        expect(history.requestStep("undo", "peer")).toEqual({ kind: "nothing" });
    });

    it("resumes only on the text it was parked with", () => {
        const resumed = editedTwice();
        resumed.resumeWith("B");
        const dropped = editedTwice();
        dropped.resumeWith("peer");

        expect(resumed.requestStep("undo", "B")).toMatchObject({ text: "A" });
        expect(dropped.requestStep("undo", "peer")).toEqual({
            kind: "nothing",
            tells: "outsideChange",
        });
    });

    it("tells the cause a lost history left it", () => {
        const history = HostOwnHistory.startedAt("T0", "editorClosed");

        expect(history.requestStep("undo", "T0")).toEqual({
            kind: "nothing",
            tells: "editorClosed",
        });
    });

    it("starts over at a checkpoint", () => {
        const history = editedTwice();

        history.checkpoint("merged");

        expect(history.requestStep("undo", "merged")).toEqual({ kind: "nothing" });
    });
});
