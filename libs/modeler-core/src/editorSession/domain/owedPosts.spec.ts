import { describe, expect, it } from "vitest";

import { OwedOrPosted, PageVisibility } from "../../kernel/domain/pageVisibility";
import { OwedPost, OwedPosts } from "./owedPosts";

type Post = readonly [OwedPost, PageVisibility | undefined];

function afterPosts(...posts: Post[]): { outcomes: OwedOrPosted[]; owed: OwedPosts } {
    const owed = new OwedPosts();
    owed.paidOnShow("document");
    owed.paidOnShow("language");
    owed.paidOnShow("scriptEdits");
    return { outcomes: posts.map(([kind, page]) => owed.post(kind, page)), owed };
}

describe("OwedPosts", () => {
    it.each<{ case: string; posts: Post[]; outcomes: string[]; dueOnShow: OwedPost[] }>([
        { case: "a fresh page", posts: [], outcomes: [], dueOnShow: [] },
        {
            case: "a shown page",
            posts: [["document", "shown"]],
            outcomes: ["post"],
            dueOnShow: [],
        },
        {
            case: "a page kept hidden",
            posts: [["document", "keptHidden"]],
            outcomes: ["owe"],
            dueOnShow: ["document"],
        },
        {
            case: "a page kept hidden for several renders",
            posts: [
                ["document", "keptHidden"],
                ["document", "keptHidden"],
            ],
            outcomes: ["owe", "owe"],
            dueOnShow: ["document"],
        },
        {
            case: "a host that reports no visibility",
            posts: [["document", undefined]],
            outcomes: ["post"],
            dueOnShow: [],
        },
        // An unloaded page asks for its document again itself once shown.
        {
            case: "an unloaded page",
            posts: [["document", "unloaded"]],
            outcomes: ["post"],
            dueOnShow: [],
        },
        {
            case: "a page shown again after a render was kept from it",
            posts: [
                ["document", "keptHidden"],
                ["document", "shown"],
            ],
            outcomes: ["owe", "post"],
            dueOnShow: [],
        },
        {
            case: "a page kept hidden whose language changed",
            posts: [["language", "keptHidden"]],
            outcomes: ["owe"],
            dueOnShow: ["language"],
        },
        // The language's re-import clears the undo history unannounced, so the document's import goes first and says so.
        {
            case: "a page kept hidden through a render and a language change",
            posts: [
                ["language", "keptHidden"],
                ["document", "keptHidden"],
            ],
            outcomes: ["owe", "owe"],
            dueOnShow: ["document", "language"],
        },
        {
            case: "a page given the language it was owed before it was shown",
            posts: [
                ["language", "keptHidden"],
                ["document", "keptHidden"],
                ["language", "shown"],
            ],
            outcomes: ["owe", "owe", "post"],
            dueOnShow: ["document"],
        },
        // Without an owed document the page syncs a script edit at the current revision.
        {
            case: "a page kept hidden that is owed no document",
            posts: [["scriptEdits", "keptHidden"]],
            outcomes: ["post"],
            dueOnShow: [],
        },
        {
            case: "a page kept hidden that is owed only its language",
            posts: [
                ["language", "keptHidden"],
                ["scriptEdits", "keptHidden"],
            ],
            outcomes: ["owe", "post"],
            dueOnShow: ["language"],
        },
        // Script edits go after the document's import, so the page syncs them at its new revision.
        {
            case: "a page kept hidden that is owed its document",
            posts: [
                ["language", "keptHidden"],
                ["document", "keptHidden"],
                ["scriptEdits", "keptHidden"],
                ["scriptEdits", "keptHidden"],
            ],
            outcomes: ["owe", "owe", "owe", "owe"],
            dueOnShow: ["document", "scriptEdits", "language"],
        },
    ])("posts or owes the posts to $case", ({ posts, outcomes, dueOnShow }) => {
        const result = afterPosts(...posts);

        expect(result.outcomes).toEqual(outcomes);
        expect(result.owed.pageChanged("shown")).toEqual(dueOnShow);
    });

    // Nothing would pay the debt, so the page would keep its old text.
    it("posts a kind nobody pays to a page kept hidden", () => {
        const owed = new OwedPosts();
        owed.paidOnShow("language");

        expect([owed.post("document", "keptHidden"), owed.pageChanged("shown")]).toEqual([
            "post",
            [],
        ]);
    });

    it("posts script edits nobody pays even to a page owed its document", () => {
        const owed = new OwedPosts();
        owed.paidOnShow("document");

        expect([
            owed.post("document", "keptHidden"),
            owed.post("scriptEdits", "keptHidden"),
            owed.pageChanged("shown"),
        ]).toEqual(["owe", "post", ["document"]]);
    });

    it.each<{ posts: Post[]; owesDocument: boolean }>([
        { posts: [], owesDocument: false },
        { posts: [["language", "keptHidden"]], owesDocument: false },
        { posts: [["document", "keptHidden"]], owesDocument: true },
        {
            posts: [
                ["document", "keptHidden"],
                ["document", "shown"],
            ],
            owesDocument: false,
        },
    ])("says whether it owes the document after $posts", ({ posts, owesDocument }) => {
        expect(afterPosts(...posts).owed.isOwed("document")).toBe(owesDocument);
    });

    it("owes one catch-up for posts kept from a hidden page, and nothing on the next show", () => {
        const { owed } = afterPosts(["document", "keptHidden"], ["document", "keptHidden"]);

        expect([owed.pageChanged("shown"), owed.pageChanged("shown")]).toEqual([["document"], []]);
    });

    // A host may report a view state change that leaves the page hidden, such as a blur.
    it.each<PageVisibility>(["keptHidden", "unloaded"])(
        "keeps what it owes while the page changes to %s",
        (page) => {
            const { owed } = afterPosts(["document", "keptHidden"]);

            expect([owed.pageChanged(page), owed.pageChanged("shown")]).toEqual([[], ["document"]]);
        },
    );
});
