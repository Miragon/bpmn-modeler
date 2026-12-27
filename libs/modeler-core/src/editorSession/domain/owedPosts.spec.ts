import { describe, expect, it } from "vitest";

import { HiddenPageCost, PageVisibility } from "../../kernel/domain/pageVisibility";
import { OwedPost, OwedPosts } from "./owedPosts";

type Post = readonly [OwedPost, PageVisibility | undefined];

function afterPosts(...posts: Post[]): { outcomes: string[]; owed: OwedPosts } {
    const owed = new OwedPosts();
    owed.paidOnShow("document");
    owed.paidOnShow("language");
    return {
        outcomes: posts.map(([kind, page]) =>
            kind === "document" ? owed.postDocument(page) : owed.post(kind, page),
        ),
        owed,
    };
}

describe("OwedPosts", () => {
    it("owes a page kept hidden nothing for a render that repeats a text it was sent", () => {
        const { owed } = afterPosts(["document", "shown"]);

        expect(owed.postDocument("keptHidden", undefined, { repeats: true })).toBe("hidden");

        expect(owed.pageChanged("shown")).toEqual([]);
    });

    it("still owes a page kept hidden the render before one that repeats it", () => {
        const { owed } = afterPosts(["document", "keptHidden"]);

        owed.postDocument("keptHidden", undefined, { repeats: true });

        expect(owed.pageChanged("shown")).toEqual(["document"]);
    });

    it.each<{ case: string; posts: Post[]; outcomes: string[]; dueOnShow: OwedPost[] }>([
        { case: "a fresh page", posts: [], outcomes: [], dueOnShow: [] },
        {
            case: "a shown page",
            posts: [["document", "shown"]],
            outcomes: ["shown"],
            dueOnShow: [],
        },
        {
            case: "a page kept hidden",
            posts: [["document", "keptHidden"]],
            outcomes: ["hidden"],
            dueOnShow: ["document"],
        },
        {
            case: "a page kept hidden for several renders",
            posts: [
                ["document", "keptHidden"],
                ["document", "keptHidden"],
            ],
            outcomes: ["hidden", "hidden"],
            dueOnShow: ["document"],
        },
        {
            case: "a host that reports no visibility",
            posts: [["document", undefined]],
            outcomes: ["shown"],
            dueOnShow: [],
        },
        // An unloaded page asks for its document again itself once shown.
        {
            case: "an unloaded page",
            posts: [["document", "unloaded"]],
            outcomes: ["shown"],
            dueOnShow: [],
        },
        {
            case: "a page shown again after a render was kept from it",
            posts: [
                ["document", "keptHidden"],
                ["document", "shown"],
            ],
            outcomes: ["hidden", "shown"],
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
            outcomes: ["owe", "hidden"],
            dueOnShow: ["document", "language"],
        },
        {
            case: "a page given the language it was owed before it was shown",
            posts: [
                ["language", "keptHidden"],
                ["document", "keptHidden"],
                ["language", "shown"],
            ],
            outcomes: ["owe", "hidden", "post"],
            dueOnShow: ["document"],
        },
    ])("posts or owes the posts to $case", ({ posts, outcomes, dueOnShow }) => {
        const result = afterPosts(...posts);

        expect(result.outcomes).toEqual(outcomes);
        expect(result.owed.pageChanged("shown")).toEqual(dueOnShow);
    });

    // Nothing would post it unmarked on show, so the page would keep the hidden cadence.
    it("sends the document unmarked to a page kept hidden when nothing pays it on show", () => {
        const owed = new OwedPosts();
        owed.paidOnShow("language");

        expect([owed.postDocument("keptHidden"), owed.pageChanged("shown")]).toEqual(["shown", []]);
    });

    // Nothing would pay the debt, so the page would keep its old labels.
    it("posts a language nobody pays to a page kept hidden", () => {
        const owed = new OwedPosts();
        owed.paidOnShow("document");

        expect([owed.post("language", "keptHidden"), owed.pageChanged("shown")]).toEqual([
            "post",
            [],
        ]);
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

    it("owes one unmarked post for renders sent to a hidden page, and nothing on the next show", () => {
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

    // The parked page boots with the newest text once shown, so nothing is due then.
    it("owes a parked page no document", () => {
        const parkable: HiddenPageCost = { hostParks: true, heavy: true, caughtUp: true };
        const { owed } = afterPosts(["document", "keptHidden"]);

        expect(owed.postDocument("keptHidden", parkable)).toBe("park");
        expect(owed.isOwed("document")).toBe(false);
        expect(owed.pageChanged("shown")).toEqual([]);
    });

    it("parks no page kept hidden when nothing pays it on show", () => {
        const owed = new OwedPosts();

        expect(
            owed.postDocument("keptHidden", { hostParks: true, heavy: true, caughtUp: true }),
        ).toBe("shown");
    });
});
