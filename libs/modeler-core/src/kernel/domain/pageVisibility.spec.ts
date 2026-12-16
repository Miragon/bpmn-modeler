import { describe, expect, it } from "vitest";

import {
    canReceivePosts,
    documentDelivery,
    PageVisibility,
    pageVisibility,
    postsNow,
    settlesOwedPosts,
    takesCommands,
} from "./pageVisibility";

describe("pageVisibility", () => {
    it.each([
        { visible: true, keptWhenHidden: false, page: "shown" },
        { visible: true, keptWhenHidden: true, page: "shown" },
        { visible: false, keptWhenHidden: true, page: "keptHidden" },
        { visible: false, keptWhenHidden: false, page: "unloaded" },
    ])(
        "calls a page with visible $visible and kept when hidden $keptWhenHidden $page",
        ({ visible, keptWhenHidden, page }) => {
            expect(pageVisibility({ visible, keptWhenHidden })).toBe(page);
        },
    );
});

describe("canReceivePosts", () => {
    it.each<{ page: PageVisibility; receives: boolean }>([
        { page: "shown", receives: true },
        { page: "keptHidden", receives: true },
        { page: "unloaded", receives: false },
    ])("says a $page page can receive a post: $receives", ({ page, receives }) => {
        expect(canReceivePosts(page)).toBe(receives);
    });
});

describe("postsNow", () => {
    // An unloaded page is posted to as before: the host drops the post and the page asks again.
    it.each<{ page: PageVisibility | undefined; posts: boolean }>([
        { page: "shown", posts: true },
        { page: "keptHidden", posts: false },
        { page: "unloaded", posts: true },
        { page: undefined, posts: true },
    ])("says a post to a $page page goes out now: $posts", ({ page, posts }) => {
        expect(postsNow(page)).toBe(posts);
    });
});

describe("documentDelivery", () => {
    it.each<{ page: PageVisibility | undefined; delivery: string }>([
        { page: "shown", delivery: "shown" },
        { page: "keptHidden", delivery: "hidden" },
        { page: "unloaded", delivery: "shown" },
        { page: undefined, delivery: "shown" },
    ])("imports the document of a $page page at the $delivery cadence", ({ page, delivery }) => {
        expect(documentDelivery(page)).toBe(delivery);
    });
});

describe("settlesOwedPosts", () => {
    it.each<{ page: PageVisibility; settles: boolean }>([
        { page: "shown", settles: true },
        { page: "keptHidden", settles: false },
        { page: "unloaded", settles: false },
    ])("says a page now $page is paid what it is owed: $settles", ({ page, settles }) => {
        expect(settlesOwedPosts(page)).toBe(settles);
    });
});

describe("takesCommands", () => {
    it.each<{ page: PageVisibility | undefined; takes: boolean }>([
        { page: "shown", takes: true },
        { page: "keptHidden", takes: false },
        { page: "unloaded", takes: false },
        { page: undefined, takes: true },
    ])("says a $page page takes a command: $takes", ({ page, takes }) => {
        expect(takesCommands(page)).toBe(takes);
    });
});
