import { describe, expect, it } from "vitest";

import {
    canReceivePosts,
    documentDelivery,
    HiddenPageCost,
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

    // The host blanked the page while hidden; it boots again once shown.
    it.each([
        { visible: false, keptWhenHidden: true, parked: true, page: "unloaded" },
        { visible: false, keptWhenHidden: true, parked: false, page: "keptHidden" },
        { visible: true, keptWhenHidden: true, parked: true, page: "shown" },
    ])(
        "calls a page with visible $visible and parked $parked $page",
        ({ visible, keptWhenHidden, parked, page }) => {
            expect(pageVisibility({ visible, keptWhenHidden, parked })).toBe(page);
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

    const PARKABLE: HiddenPageCost = { hostParks: true, heavy: true, caughtUp: true };

    it.each<{
        case: string;
        page: PageVisibility | undefined;
        cost: HiddenPageCost;
        delivery: string;
    }>([
        {
            case: "a heavy caught-up page kept hidden",
            page: "keptHidden",
            cost: PARKABLE,
            delivery: "park",
        },
        {
            case: "a page kept hidden whose host cannot park it",
            page: "keptHidden",
            cost: { ...PARKABLE, hostParks: false },
            delivery: "hidden",
        },
        {
            case: "a light page kept hidden",
            page: "keptHidden",
            cost: { ...PARKABLE, heavy: false },
            delivery: "hidden",
        },
        // It may hold an edit made during an import, or a text still waiting for one.
        {
            case: "a page kept hidden that has not imported the last text it was sent",
            page: "keptHidden",
            cost: { ...PARKABLE, caughtUp: false },
            delivery: "hidden",
        },
        { case: "a shown heavy page", page: "shown", cost: PARKABLE, delivery: "shown" },
        { case: "an unloaded heavy page", page: "unloaded", cost: PARKABLE, delivery: "shown" },
        {
            case: "a heavy page of a host without visibility",
            page: undefined,
            cost: PARKABLE,
            delivery: "shown",
        },
    ])("delivers the document of $case as $delivery", ({ page, cost, delivery }) => {
        expect(documentDelivery(page, cost)).toBe(delivery);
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
