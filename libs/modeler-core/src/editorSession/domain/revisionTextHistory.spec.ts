import { describe, expect, it } from "vitest";

import { RevisionTextHistory } from "./revisionTextHistory";

const roomy = { maxRevisions: 16, maxCharacters: 1000 };

function historyOf(
    records: ReadonlyArray<readonly [number, string]>,
    limits = roomy,
): RevisionTextHistory {
    const history = new RevisionTextHistory(limits);
    records.forEach(([revision, text]) => history.record(revision, text));
    return history;
}

function textsAt(history: RevisionTextHistory, revisions: readonly number[]) {
    return revisions.map((revision) => history.textAt(revision));
}

describe("RevisionTextHistory", () => {
    it.each([
        { revision: 0, expected: "first" },
        { revision: 1, expected: "second" },
        { revision: 2, expected: undefined },
    ])("answers $expected at revision $revision", ({ revision, expected }) => {
        const history = historyOf([
            [0, "first"],
            [1, "second"],
        ]);

        expect(history.textAt(revision)).toBe(expected);
    });

    it("keeps the last text recorded at a revision", () => {
        const history = historyOf([
            [3, "loaded"],
            [3, "page edit"],
            [3, "next page edit"],
        ]);

        expect(history.textAt(3)).toBe("next page edit");
    });

    it("holds revisions with gaps between them", () => {
        const history = historyOf([
            [0, "seed"],
            [7, "jump"],
            [12, "next jump"],
        ]);

        expect(textsAt(history, [0, 7, 12, 8])).toEqual(["seed", "jump", "next jump", undefined]);
    });

    it("forgets the oldest revision past the count limit", () => {
        const history = historyOf(
            [
                [1, "a"],
                [2, "b"],
                [3, "c"],
            ],
            { maxRevisions: 2, maxCharacters: 1000 },
        );

        expect(textsAt(history, [1, 2, 3])).toEqual([undefined, "b", "c"]);
    });

    it("forgets the oldest revisions past the character budget", () => {
        const history = historyOf(
            [
                [1, "aaaa"],
                [2, "bbbb"],
                [3, "cccc"],
            ],
            { maxRevisions: 16, maxCharacters: 8 },
        );

        expect(textsAt(history, [1, 2, 3])).toEqual([undefined, "bbbb", "cccc"]);
    });

    it("keeps the newest text even when it alone exceeds the character budget", () => {
        const history = historyOf(
            [
                [1, "aa"],
                [2, "far too long"],
            ],
            { maxRevisions: 16, maxCharacters: 4 },
        );

        expect(textsAt(history, [1, 2])).toEqual([undefined, "far too long"]);
    });

    it("releases a replaced text's characters from the budget", () => {
        const history = historyOf(
            [
                [1, "aaaa"],
                [2, "bbbb"],
                [2, "b"],
            ],
            { maxRevisions: 16, maxCharacters: 8 },
        );

        history.record(3, "ccc");

        expect(textsAt(history, [1, 2, 3])).toEqual(["aaaa", "b", "ccc"]);
    });

    it("keeps forgetting in revision order when an older revision is recorded again", () => {
        const history = historyOf(
            [
                [1, "a"],
                [2, "b"],
                [1, "a again"],
                [3, "c"],
            ],
            { maxRevisions: 2, maxCharacters: 1000 },
        );

        expect(textsAt(history, [1, 2, 3])).toEqual([undefined, "b", "c"]);
    });

    it("does not take back a revision it forgot, and forgets nothing newer for it", () => {
        const history = historyOf(
            [
                [1, "a"],
                [2, "b"],
                [3, "c"],
            ],
            { maxRevisions: 2, maxCharacters: 1000 },
        );

        history.record(1, "late write");

        expect(textsAt(history, [1, 2, 3])).toEqual([undefined, "b", "c"]);
    });

    it("ignores a record below the newest revision for a revision it never held", () => {
        const history = historyOf([
            [1, "a"],
            [5, "e"],
        ]);

        history.record(3, "never current here");

        expect(textsAt(history, [1, 3, 5])).toEqual(["a", undefined, "e"]);
    });

    it("keeps its newest revision when a late write records at an older one it holds", () => {
        const history = historyOf([
            [1, "a"],
            [5, "e"],
            [1, "late write at 1"],
        ]);

        history.record(3, "never current here");

        expect(textsAt(history, [1, 3, 5])).toEqual(["late write at 1", undefined, "e"]);
    });

    describe("a closed revision", () => {
        it.each([
            { case: "it held a text", records: [[4, "page text"]] as const },
            { case: "it was never recorded", records: [] as const },
        ])("answers no text once closed, when $case", ({ records }) => {
            const history = historyOf(records);

            history.close(4);

            expect(history.textAt(4)).toBeUndefined();
        });

        it("ignores every later record at that revision", () => {
            const history = historyOf([[4, "page text"]]);
            history.close(4);

            history.record(4, "the core's write read back");

            expect(history.textAt(4)).toBeUndefined();
        });

        it("leaves the next revision open", () => {
            const history = historyOf([[4, "page text"]]);
            history.close(4);

            history.record(5, "after an outside change");

            expect(history.textAt(5)).toBe("after an outside change");
        });

        it("counts toward the count limit", () => {
            const history = historyOf(
                [
                    [1, "a"],
                    [2, "b"],
                ],
                { maxRevisions: 2, maxCharacters: 1000 },
            );

            history.close(3);

            expect(textsAt(history, [1, 2])).toEqual([undefined, "b"]);
        });

        it("frees the characters of the text it held", () => {
            const history = historyOf(
                [
                    [1, "aaaa"],
                    [2, "bbbb"],
                ],
                { maxRevisions: 16, maxCharacters: 8 },
            );
            history.close(2);

            history.record(3, "cccc");

            expect(textsAt(history, [1, 2, 3])).toEqual(["aaaa", undefined, "cccc"]);
        });

        it("ignores a close below the newest revision for a revision it does not hold", () => {
            const history = historyOf(
                [
                    [1, "a"],
                    [2, "b"],
                ],
                { maxRevisions: 2, maxCharacters: 1000 },
            );

            history.close(0);

            expect(textsAt(history, [1, 2])).toEqual(["a", "b"]);
        });
    });
});
