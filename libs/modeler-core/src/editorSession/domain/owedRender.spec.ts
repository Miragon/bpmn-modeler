import { describe, expect, it } from "vitest";

import { OwedRender, PageVisibility, pageVisibility } from "./owedRender";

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

describe("OwedRender", () => {
    function afterRenders(...pages: PageVisibility[]): {
        renders: ("post" | "owe")[];
        owed: OwedRender;
    } {
        const owed = new OwedRender();
        return { renders: pages.map((page) => owed.render(page)), owed };
    }

    it.each<{ case: string; pages: PageVisibility[]; renders: string[]; dueOnShow: boolean }>([
        { case: "a fresh page", pages: [], renders: [], dueOnShow: false },
        { case: "a shown page", pages: ["shown"], renders: ["post"], dueOnShow: false },
        {
            case: "a page kept hidden",
            pages: ["keptHidden"],
            renders: ["owe"],
            dueOnShow: true,
        },
        {
            case: "a page kept hidden for several renders",
            pages: ["keptHidden", "keptHidden"],
            renders: ["owe", "owe"],
            dueOnShow: true,
        },
        // An unloaded page asks for its document again itself once shown.
        { case: "an unloaded page", pages: ["unloaded"], renders: ["post"], dueOnShow: false },
        {
            case: "a page shown again after a render was kept from it",
            pages: ["keptHidden", "shown"],
            renders: ["owe", "post"],
            dueOnShow: false,
        },
    ])("posts or owes the renders of $case", ({ pages, renders, dueOnShow }) => {
        const result = afterRenders(...pages);

        expect(result.renders).toEqual(renders);
        expect(result.owed.pageChanged("shown")).toBe(dueOnShow);
    });

    it("owes one catch-up for renders kept from a hidden page, and nothing on the next show", () => {
        const { owed } = afterRenders("keptHidden", "keptHidden");

        expect([owed.pageChanged("shown"), owed.pageChanged("shown")]).toEqual([true, false]);
    });

    // A host may report a view state change that leaves the page hidden, such as a blur.
    it.each<PageVisibility>(["keptHidden", "unloaded"])(
        "keeps what it owes while the page changes to %s",
        (page) => {
            const { owed } = afterRenders("keptHidden");

            expect([owed.pageChanged(page), owed.pageChanged("shown")]).toEqual([false, true]);
        },
    );
});
