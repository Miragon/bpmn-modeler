import { describe, expect, it } from "vitest";

import { PageVisibility, pageVisibility, takesImportNow } from "./pageVisibility";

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

describe("takesImportNow", () => {
    // An unloaded page is posted to as before: the host drops the post and the page asks again.
    it.each<{ page: PageVisibility; takes: boolean }>([
        { page: "shown", takes: true },
        { page: "keptHidden", takes: false },
        { page: "unloaded", takes: true },
    ])("says a $page page takes an import now: $takes", ({ page, takes }) => {
        expect(takesImportNow(page)).toBe(takes);
    });
});
