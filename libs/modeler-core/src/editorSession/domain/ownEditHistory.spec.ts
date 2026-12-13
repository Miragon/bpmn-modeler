import { describe, expect, it } from "vitest";

import type { EditorHistoryStep, HistoryMove } from "@miragon/bpmn-modeler-shared";

import { OwnEditHistory } from "./ownEditHistory";

type Sync = readonly [text: string, moves: readonly HistoryMove[]];

function historyOf(start: string, syncs: readonly Sync[]): OwnEditHistory {
    const history = OwnEditHistory.startedAt(start);
    syncs.forEach(([text, moves]) => history.pageSynced(text, moves));
    return history;
}

/** Takes host steps one after another from `current` until the history holds none. */
function stepsFrom(history: OwnEditHistory, step: EditorHistoryStep, current: string): string[] {
    const written: string[] = [];
    let text = current;
    for (let target = history.requestStep(step, text); target.kind === "write";) {
        history.stepWritten(target.toIndex);
        written.push(target.text);
        text = target.text;
        target = history.requestStep(step, text);
    }
    return written;
}

const EXECUTE: readonly HistoryMove[] = ["execute"];

describe("OwnEditHistory", () => {
    describe("the page's syncs", () => {
        it.each<{ case: string; syncs: Sync[]; current: string; undo: string[]; redo: string[] }>([
            {
                case: "an execute appends a step",
                syncs: [
                    ["T1", EXECUTE],
                    ["T2", EXECUTE],
                ],
                current: "T2",
                undo: ["T1", "T0"],
                redo: [],
            },
            {
                case: "an undo overwrites the text it moved to and keeps the redo tail",
                syncs: [
                    ["T1", EXECUTE],
                    ["T2", EXECUTE],
                    ["T1'", ["undo"]],
                ],
                current: "T1'",
                undo: ["T0"],
                redo: ["T2"],
            },
            {
                case: "a redo moves up the tail",
                syncs: [
                    ["T1", EXECUTE],
                    ["T2", EXECUTE],
                    ["T1", ["undo"]],
                    ["T2", ["redo"]],
                ],
                current: "T2",
                undo: ["T1", "T0"],
                redo: [],
            },
            {
                case: "an execute after an undo drops the redo tail",
                syncs: [
                    ["T1", EXECUTE],
                    ["T2", EXECUTE],
                    ["T1", ["undo"]],
                    ["T3", EXECUTE],
                ],
                current: "T3",
                undo: ["T1", "T0"],
                redo: [],
            },
            {
                case: "an execute after two undos drops the whole tail above them",
                syncs: [
                    ["T1", EXECUTE],
                    ["T2", EXECUTE],
                    ["T3", EXECUTE],
                    ["T1", ["undo", "undo"]],
                    ["T4", EXECUTE],
                ],
                current: "T4",
                undo: ["T1", "T0"],
                redo: [],
            },
            {
                case: "an undo and an execute in one sync drop the tail above the undo",
                syncs: [
                    ["T1", EXECUTE],
                    ["T2", EXECUTE],
                    ["T3", ["undo", "execute"]],
                ],
                current: "T3",
                undo: ["T1", "T0"],
                redo: [],
            },
            {
                case: "two executes in one sync after undos drop the tail above the first",
                syncs: [
                    ["T1", EXECUTE],
                    ["T2", EXECUTE],
                    ["T3", EXECUTE],
                    ["T1", ["undo", "undo"]],
                    ["T5", ["execute", "execute"]],
                ],
                current: "T5",
                undo: ["T1", "T0"],
                redo: [],
            },
            {
                case: "two executes in one sync leave a step without a text, which a step skips",
                syncs: [["T2", ["execute", "execute"]]],
                current: "T2",
                undo: ["T0"],
                redo: [],
            },
            {
                case: "an execute and an undo in one sync leave no redo text",
                syncs: [
                    ["T1", EXECUTE],
                    ["T1", ["execute", "undo"]],
                ],
                current: "T1",
                undo: ["T0"],
                redo: [],
            },
            {
                case: "a sync without moves amends the step it is at",
                syncs: [
                    ["T1", EXECUTE],
                    ["T1 panel edit", []],
                ],
                current: "T1 panel edit",
                undo: ["T0"],
                redo: [],
            },
            {
                case: "an undo past the first step stores the page's text below it",
                syncs: [
                    ["T1", EXECUTE],
                    ["T0", ["undo", "undo"]],
                    ["T1", ["redo"]],
                ],
                current: "T1",
                undo: ["T0"],
                redo: [],
            },
            {
                case: "a no-op command leaves a step with the same text, which a step skips",
                syncs: [
                    ["T1", EXECUTE],
                    ["T1", EXECUTE],
                ],
                current: "T1",
                undo: ["T0"],
                redo: [],
            },
        ])("$case", ({ syncs, current, undo, redo }) => {
            expect(stepsFrom(historyOf("T0", syncs), "undo", current)).toEqual(undo);
            expect(stepsFrom(historyOf("T0", syncs), "redo", current)).toEqual(redo);
        });

        it("takes back to the text before edit A after A, B and a page undo, not to A and B", () => {
            const history = historyOf("T0", [
                ["TA", EXECUTE],
                ["TAB", EXECUTE],
                ["TA'", ["undo"]],
            ]);

            expect(stepsFrom(history, "undo", "TA'")).toEqual(["T0"]);
            expect(stepsFrom(history, "redo", "T0")).toEqual(["TA'", "TAB"]);
        });

        it("drops the tail above a host step at the next edit", () => {
            const history = historyOf("T0", [
                ["T1", EXECUTE],
                ["T2", EXECUTE],
            ]);
            const target = history.requestStep("undo", "T2");
            if (target.kind === "write") history.stepWritten(target.toIndex);

            history.pageSynced("T3", EXECUTE);

            expect(stepsFrom(history, "redo", "T3")).toEqual([]);
            expect(stepsFrom(history, "undo", "T3")).toEqual(["T1", "T0"]);
        });

        it("sets a checkpoint at a text whose moves it could not read", () => {
            const history = historyOf("T0", [
                ["T1", EXECUTE],
                ["T2", EXECUTE],
            ]);

            history.pageSynced("T3", "unreadable");

            expect(stepsFrom(history, "undo", "T3")).toEqual([]);
            expect(stepsFrom(history, "redo", "T3")).toEqual([]);
            expect(history.causeLostOnClose()).toBeUndefined();
        });

        it("keeps the page's order when the page undoes below the oldest text it kept", () => {
            const undoneBelowTrim = () => {
                const history = historyOf("T0", [
                    ["T1", EXECUTE],
                    ["T2", EXECUTE],
                    ["T3", EXECUTE],
                ]);
                history.trimTo(2 + 2);
                history.pageSynced("T2", ["undo"]);
                history.pageSynced("T1", ["undo"]);
                return history;
            };
            const redoneAfter = undoneBelowTrim();
            redoneAfter.pageSynced("T2", ["redo"]);
            redoneAfter.pageSynced("T3", ["redo"]);

            expect(stepsFrom(undoneBelowTrim(), "redo", "T1")).toEqual(["T2", "T3"]);
            expect(stepsFrom(redoneAfter, "undo", "T3")).toEqual(["T2", "T1"]);
        });

        it("keeps its texts across many steps of large texts", () => {
            const lines = Array.from({ length: 300 }, (_, line) => `<shape id="S${line}"/>`);
            const texts = Array.from({ length: 20 }, (_, edit) =>
                lines
                    .map((line, at) => (at % 20 === edit ? `${line}<!-- ${edit} -->` : line))
                    .join("\n"),
            );
            const history = historyOf(
                texts[0],
                texts.slice(1).map((text) => [text, EXECUTE] as const),
            );

            expect(stepsFrom(history, "undo", texts[19])).toEqual(texts.slice(0, 19).reverse());
            expect(stepsFrom(history, "redo", texts[0])).toEqual(texts.slice(1));
        });
    });

    describe("what it owes", () => {
        it("tells nothing when it never lost a step", () => {
            expect(OwnEditHistory.startedAt("T0").requestStep("undo", "T0")).toEqual({
                kind: "nothing",
            });
        });

        it("tells what a closed history owes once, at the first step it cannot take", () => {
            const history = OwnEditHistory.startedAt("T0", "editorClosed");

            expect(history.requestStep("undo", "T0")).toEqual({
                kind: "nothing",
                tells: "editorClosed",
            });
            expect(history.requestStep("undo", "T0")).toEqual({ kind: "nothing" });
        });

        it("clears at an outside change and tells it once", () => {
            const history = historyOf("T0", [["T1", EXECUTE]]);

            history.outsideChange("P");

            expect(history.requestStep("undo", "P")).toEqual({
                kind: "nothing",
                tells: "outsideChange",
            });
            expect(history.requestStep("undo", "P")).toEqual({ kind: "nothing" });
        });

        it("owes nothing for an outside change while it holds no step", () => {
            const history = OwnEditHistory.startedAt("T0");

            history.outsideChange("P");

            expect(history.requestStep("undo", "P")).toEqual({ kind: "nothing" });
        });

        it.each([
            ["the same text", "a\nb"],
            ["the same text with other line breaks", "a\r\nb"],
        ])("keeps its steps at an outside change to %s", (_, changedTo) => {
            const history = historyOf("T0", [["a\nb", EXECUTE]]);

            history.outsideChange(changedTo);

            expect(stepsFrom(history, "undo", changedTo)).toEqual(["T0"]);
        });

        it("keeps what it owes at a checkpoint and steps from the checkpoint on", () => {
            const history = historyOf("T0", [["T1", EXECUTE]]);
            history.outsideChange("P");
            history.pageSynced("P1", EXECUTE);

            history.checkpoint("M");
            history.pageSynced("M1", EXECUTE);

            expect(history.requestStep("undo", "M1")).toEqual({
                kind: "write",
                text: "M",
                toIndex: 2,
            });
            history.stepWritten(2);
            expect(history.requestStep("undo", "M")).toEqual({
                kind: "nothing",
                tells: "outsideChange",
            });
        });

        it("owes nothing for a checkpoint it set itself", () => {
            const history = historyOf("T0", [["T1", EXECUTE]]);

            history.checkpoint("M");

            expect(history.requestStep("undo", "M")).toEqual({ kind: "nothing" });
        });

        it("resets as an outside change when asked for a step on a text it does not hold", () => {
            const history = historyOf("T0", [["T1", EXECUTE]]);

            expect(history.requestStep("undo", "P")).toEqual({
                kind: "nothing",
                tells: "outsideChange",
            });
            expect(history.requestStep("redo", "P")).toEqual({ kind: "nothing" });
            history.pageSynced("P1", EXECUTE);
            expect(stepsFrom(history, "undo", "P1")).toEqual(["P"]);
        });

        it("tells what it owes once, when asked after a step it could not write", () => {
            const history = historyOf("T0", [["T1", EXECUTE]]);
            history.outsideChange("P");

            expect(history.tellOwed()).toBe("outsideChange");
            expect(history.tellOwed()).toBeUndefined();
        });
    });

    describe("resuming after its editor reopened", () => {
        it.each([
            ["the text it left", "a\nb"],
            ["that text with other line breaks", "a\r\nb"],
        ])("resumes on %s", (_, reopenedOn) => {
            const history = historyOf("T0", [["a\nb", EXECUTE]]);

            expect(history.resumeWith(reopenedOn)).toBe("resumed");
            expect(stepsFrom(history, "undo", reopenedOn)).toEqual(["T0"]);
        });

        it("drops its steps on another text and owes the outside change", () => {
            const history = historyOf("T0", [["T1", EXECUTE]]);

            expect(history.resumeWith("P")).toBe("dropped");
            expect(history.requestStep("undo", "P")).toEqual({
                kind: "nothing",
                tells: "outsideChange",
            });
        });

        it("steps from the text it reopened on after it dropped the others", () => {
            const history = historyOf("T0", [["T1", EXECUTE]]);
            history.resumeWith("P");
            history.tellOwed();

            history.pageSynced("P1", EXECUTE);

            expect(stepsFrom(history, "undo", "P1")).toEqual(["P"]);
        });

        it("owes nothing on another text when it held no step", () => {
            const history = OwnEditHistory.startedAt("T0");

            expect(history.resumeWith("P")).toBe("dropped");
            expect(history.requestStep("undo", "P")).toEqual({ kind: "nothing" });
        });
    });

    it("ignores a step written to a position it no longer holds", () => {
        const history = historyOf("T0", [["T1", EXECUTE]]);

        history.stepWritten(7);

        expect(stepsFrom(history, "undo", "T1")).toEqual(["T0"]);
    });

    describe("what closing it loses", () => {
        it.each<{ case: string; history: () => OwnEditHistory; lost: string | undefined }>([
            {
                case: "nothing without steps",
                history: () => OwnEditHistory.startedAt("T0"),
                lost: undefined,
            },
            {
                case: "nothing when every step holds the same text",
                history: () => historyOf("T0", [["T0", EXECUTE]]),
                lost: undefined,
            },
            {
                case: "its steps",
                history: () => historyOf("T0", [["T1", EXECUTE]]),
                lost: "editorClosed",
            },
            {
                case: "the cause it still owes",
                history: () => {
                    const history = historyOf("T0", [["T1", EXECUTE]]);
                    history.outsideChange("P");
                    return history;
                },
                lost: "outsideChange",
            },
            {
                case: "the steps it dropped to fit, when none is left",
                history: () => {
                    const history = historyOf("T0", [["T1", EXECUTE]]);
                    history.trimTo(0);
                    return history;
                },
                lost: "editorClosed",
            },
            {
                case: "its steps over a cause it owes",
                history: () => {
                    const history = historyOf("T0", [["T1", EXECUTE]]);
                    history.outsideChange("P");
                    history.pageSynced("P1", EXECUTE);
                    return history;
                },
                lost: "editorClosed",
            },
        ])("$case", ({ history, lost }) => {
            expect(history().causeLostOnClose()).toBe(lost);
        });
    });

    describe("its size", () => {
        it("counts an edit of a document with other line breaks at the edit's size", () => {
            const history = historyOf("<a/>\r\n<b/>\r\n", [["<a/>\n<c/>\n", EXECUTE]]);

            expect(history.sizeInCharacters()).toBe("<a/>\n<c/>\n".length + 2);
            expect(stepsFrom(history, "undo", "<a/>\r\n<c/>\r\n")).toEqual(["<a/>\n<b/>\n"]);
        });

        it("counts the cursor's text and what each step replaced", () => {
            const history = historyOf("abc", [
                ["abcd", EXECUTE],
                ["abXd", EXECUTE],
            ]);

            expect(history.sizeInCharacters()).toBe(4 + 1 + 2);
        });

        it("drops the oldest steps first and keeps the cursor", () => {
            const history = historyOf("T0", [
                ["T1", EXECUTE],
                ["T2", EXECUTE],
                ["T3", EXECUTE],
            ]);

            history.trimTo(2 + 2 * 2);

            expect(history.sizeInCharacters()).toBe(6);
            expect(history.requestStep("undo", "T3")).toEqual({
                kind: "write",
                text: "T2",
                toIndex: 2,
            });
            expect(stepsFrom(history, "undo", "T3")).toEqual(["T2", "T1"]);
        });

        it("keeps the cursor when nothing else fits, and steps on from it", () => {
            const history = historyOf("T0", [["T1", EXECUTE]]);

            history.trimTo(0);
            history.pageSynced("T2", EXECUTE);

            expect(stepsFrom(history, "undo", "T2")).toEqual(["T1"]);
        });

        it("drops the redo tail from its top once nothing is left below the cursor", () => {
            const history = historyOf("T0", [
                ["T1", EXECUTE],
                ["T2", EXECUTE],
                ["T0", ["undo", "undo"]],
            ]);
            history.trimTo(2);

            expect(stepsFrom(history, "redo", "T0")).toEqual([]);
            expect(history.causeLostOnClose()).toBe("editorClosed");
            history.pageSynced("T5", EXECUTE);
            expect(stepsFrom(history, "undo", "T5")).toEqual(["T0"]);
        });

        it.each([
            { budget: 4, redo: ["T1"] },
            { budget: 6, redo: ["T1", "T2"] },
        ])("keeps as much of the redo tail as $budget characters fit", ({ budget, redo }) => {
            const history = historyOf("T0", [
                ["T1", EXECUTE],
                ["T2", EXECUTE],
                ["T0", ["undo", "undo"]],
            ]);

            history.trimTo(budget);

            expect(stepsFrom(history, "redo", "T0")).toEqual(redo);
        });

        it("tells the closed editor at the first undo past the steps it dropped, once resumed", () => {
            const history = historyOf("T0", [
                ["T1", EXECUTE],
                ["T2", EXECUTE],
            ]);
            history.trimTo(2 + 2);

            expect(history.resumeWith("T2")).toBe("resumed");
            expect(history.requestStep("undo", "T2")).toEqual({
                kind: "write",
                text: "T1",
                toIndex: 1,
            });
            history.stepWritten(1);
            expect(history.requestStep("undo", "T1")).toEqual({
                kind: "nothing",
                tells: "editorClosed",
            });
        });

        it("tells nothing past the steps it dropped while its editor stayed open", () => {
            const history = historyOf("T0", [
                ["T1", EXECUTE],
                ["T2", EXECUTE],
            ]);
            history.trimTo(2 + 2);

            history.stepWritten(1);
            expect(history.requestStep("undo", "T1")).toEqual({ kind: "nothing" });
        });

        it("owes the outside change that clears a history it trimmed to nothing", () => {
            const history = historyOf("T0", [["T1", EXECUTE]]);
            history.trimTo(0);

            history.outsideChange("P");

            expect(history.requestStep("undo", "P")).toEqual({
                kind: "nothing",
                tells: "outsideChange",
            });
        });

        it("loses nothing on close for the steps it dropped below a later checkpoint", () => {
            const history = historyOf("T0", [["T1", EXECUTE]]);
            history.trimTo(0);

            history.checkpoint("M");

            expect(history.causeLostOnClose()).toBeUndefined();
        });

        it("keeps a step the budget fits", () => {
            const history = historyOf("T0", [["T1", EXECUTE]]);

            history.trimTo(4);

            expect(stepsFrom(history, "undo", "T1")).toEqual(["T0"]);
        });
    });
});
