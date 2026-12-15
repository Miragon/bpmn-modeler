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

    describe("the revision the page imported", () => {
        it("keeps its text past the count limit", () => {
            const history = historyOf([[1, "shown"]], { maxRevisions: 2, maxCharacters: 1000 });
            history.importedByPage(1);

            [2, 3, 4].forEach((revision) => history.record(revision, `outside ${revision}`));

            expect(textsAt(history, [1, 2, 3, 4])).toEqual([
                "shown",
                undefined,
                undefined,
                "outside 4",
            ]);
        });

        it("keeps its text past the character budget, and the newest text too", () => {
            const history = historyOf([[1, "shown"]], { maxRevisions: 16, maxCharacters: 8 });
            history.importedByPage(1);

            history.record(2, "bbbbbb");
            history.record(3, "far too long");

            expect(textsAt(history, [1, 2, 3])).toEqual(["shown", undefined, "far too long"]);
        });

        it("keeps the page's newest edit recorded at it", () => {
            const history = historyOf([[1, "shown"]], { maxRevisions: 2, maxCharacters: 1000 });
            history.importedByPage(1);
            history.record(2, "outside");
            history.record(3, "merged");

            history.record(1, "page edit");
            history.record(4, "merged again");

            expect(textsAt(history, [1, 3, 4])).toEqual(["page edit", undefined, "merged again"]);
        });

        it("lets the older one go once the page imported a newer one", () => {
            const history = historyOf([[1, "shown"]], { maxRevisions: 2, maxCharacters: 1000 });
            history.importedByPage(1);
            history.record(2, "outside");
            history.record(3, "shown next");

            history.importedByPage(3);
            history.record(4, "outside again");

            expect(textsAt(history, [1, 3, 4])).toEqual([undefined, "shown next", "outside again"]);
        });

        it("lets the older one go at once when it held the history past its limits", () => {
            const history = historyOf([[1, "shown"]], { maxRevisions: 1, maxCharacters: 1000 });
            history.importedByPage(1);
            history.record(2, "shown next");

            history.importedByPage(2);

            expect(textsAt(history, [1, 2])).toEqual([undefined, "shown next"]);
        });

        it("forgets in revision order around it", () => {
            const history = historyOf(
                [
                    [1, "a"],
                    [2, "shown"],
                ],
                { maxRevisions: 2, maxCharacters: 1000 },
            );
            history.importedByPage(2);

            history.record(3, "c");
            history.record(4, "d");

            expect(textsAt(history, [1, 2, 3, 4])).toEqual([undefined, "shown", undefined, "d"]);
        });

        // Imports only move forward: the page syncs at the newest one it imported.
        it("does not move back to an older revision the page reports", () => {
            const history = historyOf([[1, "a"]], { maxRevisions: 2, maxCharacters: 1000 });
            history.record(3, "shown");
            history.importedByPage(3);

            history.importedByPage(1);
            history.record(4, "d");
            history.record(5, "e");

            expect(textsAt(history, [3, 4, 5])).toEqual(["shown", undefined, "e"]);
        });

        it("answers no text once closed", () => {
            const history = historyOf([[1, "shown"]]);
            history.importedByPage(1);

            history.close(1);

            expect(history.textAt(1)).toBeUndefined();
        });
    });

    describe("a revision sent to the page", () => {
        const tight = { maxRevisions: 3, maxCharacters: 1000 };

        /** Records each step's text, then tells the history what the step says of the page. */
        function play(
            steps: ReadonlyArray<{
                readonly revision: number;
                readonly page?: "sent" | "imported";
            }>,
            then: ReadonlyArray<readonly ["sent" | "imported", number]> = [],
        ): RevisionTextHistory {
            const history = new RevisionTextHistory(tight);
            for (const { revision, page } of steps) {
                history.record(revision, `text ${revision}`);
                if (page === "sent") history.sentToPage(revision);
                if (page === "imported") history.importedByPage(revision);
            }
            for (const [page, revision] of then) {
                if (page === "sent") history.sentToPage(revision);
                else history.importedByPage(revision);
            }
            for (let revision = 10; revision <= 12; revision++) {
                history.record(revision, `outside ${revision}`);
            }
            return history;
        }

        it.each([
            {
                case: "keeps every revision sent until the page imports one",
                history: () =>
                    play([
                        { revision: 1, page: "sent" },
                        { revision: 2, page: "sent" },
                    ]),
                kept: [1, 2],
            },
            {
                case: "keeps a revision sent after the one the page imported",
                history: () =>
                    play([
                        { revision: 1, page: "imported" },
                        { revision: 2, page: "sent" },
                    ]),
                kept: [1, 2],
            },
            {
                case: "keeps a sent revision newer than the one the page imported",
                history: () =>
                    play(
                        [
                            { revision: 1, page: "sent" },
                            { revision: 2, page: "sent" },
                        ],
                        [["imported", 1]],
                    ),
                kept: [1, 2],
            },
            {
                case: "lets every older sent revision go once the page imported a newer one",
                history: () =>
                    play(
                        [
                            { revision: 1, page: "sent" },
                            { revision: 2, page: "sent" },
                        ],
                        [["imported", 2]],
                    ),
                kept: [2],
            },
            {
                case: "keeps no revision sent below the one the page imported",
                history: () =>
                    play([{ revision: 1 }, { revision: 2, page: "imported" }], [["sent", 1]]),
                kept: [2],
            },
        ])("$case", ({ history, kept }) => {
            expect(textsAt(history(), [1, 2])).toEqual(
                [1, 2].map((revision) =>
                    kept.includes(revision) ? `text ${revision}` : undefined,
                ),
            );
        });

        it("keeps nothing for a send of a revision it did not hold yet", () => {
            const history = new RevisionTextHistory(tight);
            history.sentToPage(1);

            [1, 2, 3, 4].forEach((revision) => history.record(revision, `text ${revision}`));

            expect(textsAt(history, [1, 2, 3, 4])).toEqual([
                undefined,
                "text 2",
                "text 3",
                "text 4",
            ]);
        });

        // A page whose imports keep failing reports none, so its sends get limits of their own.
        it("keeps unreported sends within a count limit of their own, giving up the oldest but one first", () => {
            const history = historyOf([[1, "imported"]], tight);
            history.importedByPage(1);

            for (let revision = 2; revision <= 6; revision++) {
                history.record(revision, `sent ${revision}`);
                history.sentToPage(revision);
            }

            expect(textsAt(history, [1, 2, 3, 4, 5, 6])).toEqual([
                "imported",
                "sent 2",
                undefined,
                undefined,
                "sent 5",
                "sent 6",
            ]);
        });

        it("keeps unreported sends within a character budget of their own, giving up the oldest but one first", () => {
            const history = new RevisionTextHistory({ maxRevisions: 16, maxCharacters: 8 });
            for (let revision = 1; revision <= 4; revision++) {
                history.record(revision, "aaa");
                history.sentToPage(revision);
            }

            expect(textsAt(history, [1, 2, 3, 4])).toEqual(["aaa", undefined, undefined, "aaa"]);
        });

        // The page imports the oldest one first unless it was busy, and may report it only after many more.
        it("keeps the oldest unreported send past the limits until the page reports an import", () => {
            const history = new RevisionTextHistory(tight);
            for (let revision = 1; revision <= 20; revision++) {
                history.record(revision, `sent ${revision}`);
                history.sentToPage(revision);
            }

            history.importedByPage(1);

            expect(textsAt(history, [1, 2, 19, 20])).toEqual([
                "sent 1",
                undefined,
                "sent 19",
                "sent 20",
            ]);
        });

        // A page reloaded at the revision it imported is sent that revision again.
        it("keeps the oldest send newer than the imported revision when that one is sent again", () => {
            const history = historyOf([[1, "imported"]], tight);
            history.importedByPage(1);
            history.sentToPage(1);

            for (let revision = 2; revision <= 6; revision++) {
                history.record(revision, `sent ${revision}`);
                history.sentToPage(revision);
            }

            expect(textsAt(history, [1, 2, 3])).toEqual(["imported", "sent 2", undefined]);
        });

        it("keeps a send that alone exceeds the character budget beside the import and the newest", () => {
            const history = historyOf([[1, "aaaa"]], { maxRevisions: 16, maxCharacters: 6 });
            history.importedByPage(1);
            history.record(2, "bbbbbbbb");
            history.sentToPage(2);

            history.record(3, "cccccccc");
            history.sentToPage(3);

            expect(textsAt(history, [1, 2, 3])).toEqual(["aaaa", "bbbbbbbb", "cccccccc"]);
        });

        it("counts no unreported send against the other revisions' limits", () => {
            const history = historyOf(
                [
                    [1, "a"],
                    [2, "b"],
                ],
                { maxRevisions: 2, maxCharacters: 1000 },
            );

            for (let revision = 3; revision <= 5; revision++) {
                history.record(revision, `sent ${revision}`);
                history.sentToPage(revision);
            }

            expect(textsAt(history, [1, 2, 3, 4, 5])).toEqual([
                undefined,
                "b",
                "sent 3",
                undefined,
                "sent 5",
            ]);
        });

        it("counts a send the page reported against the other revisions' limits again", () => {
            const history = new RevisionTextHistory({ maxRevisions: 2, maxCharacters: 1000 });
            history.record(1, "a");
            history.record(2, "sent");
            history.sentToPage(2);
            history.record(3, "c");

            history.importedByPage(2);

            expect(textsAt(history, [1, 2, 3])).toEqual([undefined, "sent", "c"]);
        });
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
