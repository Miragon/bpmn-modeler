import { describe, expect, it } from "vitest";

import { PageVisibility } from "../../kernel/domain/pageVisibility";
import { OwedPost, OwedRender } from "./owedRender";

type Post = readonly [OwedPost, PageVisibility];

function afterPosts(...posts: Post[]): { outcomes: ("post" | "owe")[]; owed: OwedRender } {
    const owed = new OwedRender();
    return { outcomes: posts.map(([kind, page]) => owed.post(kind, page)), owed };
}

describe("OwedRender", () => {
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
    ])("posts or owes the posts to $case", ({ posts, outcomes, dueOnShow }) => {
        const result = afterPosts(...posts);

        expect(result.outcomes).toEqual(outcomes);
        expect(result.owed.pageChanged("shown")).toEqual(dueOnShow);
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
