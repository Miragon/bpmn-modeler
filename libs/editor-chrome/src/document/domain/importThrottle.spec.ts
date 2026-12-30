import { describe, expect, it } from "vitest";

import type { ImportCadence } from "@miragon/bpmn-modeler-types/domain";

import {
    CROSSING_HOLD_MS,
    HIDDEN_IMPORT_FLOOR_MS,
    HostImportThrottle,
    IMPORT_THROTTLE_MIN_MS,
    importCadence,
    importsOnShow,
    importWindowMs,
    repeatsText,
    showsAgain,
} from "./importThrottle";
import type { OwnEditsEffect } from "./ownSyncs";

/** Imports `item` from `start` to `end` through the throttle, as the scheduler does. */
function importFor<T>(
    throttle: HostImportThrottle<T>,
    start: number,
    end: number,
): { readonly item: T } | undefined {
    const taken = throttle.start(start);
    throttle.ended(end);
    return taken;
}

describe("HostImportThrottle", () => {
    it("imports the first push of a quiet period at once", () => {
        const throttle = new HostImportThrottle<string>();

        expect(throttle.offer("a", 1000)).toEqual({ kind: "importNow" });
        expect(throttle.start(1000)).toEqual({ item: "a" });
    });

    it.each([
        { pushedAfterEnd: 0, expected: { kind: "waitUntil", at: 1010 + IMPORT_THROTTLE_MIN_MS } },
        {
            pushedAfterEnd: IMPORT_THROTTLE_MIN_MS - 1,
            expected: { kind: "waitUntil", at: 1010 + IMPORT_THROTTLE_MIN_MS },
        },
        { pushedAfterEnd: IMPORT_THROTTLE_MIN_MS, expected: { kind: "importNow" } },
    ])(
        "answers $expected.kind to a push $pushedAfterEnd ms after a 10 ms import ended",
        ({ pushedAfterEnd, expected }) => {
            const throttle = new HostImportThrottle<string>();
            throttle.offer("a", 1000);
            importFor(throttle, 1000, 1010);

            expect(throttle.offer("b", 1010 + pushedAfterEnd)).toEqual(expected);
        },
    );

    it("keeps only the newest push held for the window's end", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);
        importFor(throttle, 0, 10);

        throttle.offer("b", 50);
        throttle.offer("c", 100);

        expect(throttle.isPending).toBe(true);
        expect(throttle.release()).toBe(true);
        expect(throttle.offer("c", 305)).toEqual({ kind: "held" });
        expect(throttle.start(310)).toEqual({ item: "c" });
    });

    it("holds every push while an import is queued and hands the newest to it when it starts", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);

        expect(throttle.offer("b", 5)).toEqual({ kind: "held" });
        expect(throttle.isPending).toBe(true);
        expect(throttle.start(20)).toEqual({ item: "b" });
    });

    it("holds every push while an import runs and opens the window when it ends", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);
        throttle.start(0);

        expect(throttle.offer("b", 5)).toEqual({ kind: "held" });
        expect(throttle.ended(10)).toEqual({ kind: "waitUntil", at: 10 + IMPORT_THROTTLE_MIN_MS });
        expect(throttle.release()).toBe(true);
    });

    it("opens no window when nothing waits at an import's end", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);
        throttle.start(0);
        expect(throttle.isPending).toBe(true);

        expect(throttle.ended(10)).toBeUndefined();
        expect(throttle.isPending).toBe(false);
    });

    it("widens the window to an import that took longer than the floor", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);
        throttle.start(100);

        throttle.offer("b", 200);

        expect(throttle.ended(600)).toEqual({ kind: "waitUntil", at: 1100 });
    });

    it("measures the import from when it started, not from when it was queued", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);
        throttle.start(500);
        throttle.offer("b", 505);

        expect(throttle.ended(510)).toEqual({
            kind: "waitUntil",
            at: 510 + IMPORT_THROTTLE_MIN_MS,
        });
    });

    it("imports at once again after a quiet window", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);
        importFor(throttle, 0, 10);
        throttle.offer("b", 100);
        throttle.release();
        importFor(throttle, 310, 320);

        expect(throttle.offer("c", 320 + IMPORT_THROTTLE_MIN_MS)).toEqual({ kind: "importNow" });
    });

    it("imports a push held behind the first document at once when that import ends", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.startForced(0);

        expect(throttle.offer("a", 5)).toEqual({ kind: "held" });
        expect(throttle.ended(20)).toEqual({ kind: "importNow" });
        expect(throttle.offer("a", 20)).toEqual({ kind: "held" });
        expect(throttle.start(20)).toEqual({ item: "a" });
    });

    it("opens no window after the first document", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.startForced(0);
        throttle.ended(20);

        expect(throttle.offer("a", 21)).toEqual({ kind: "importNow" });
    });

    // The host reads the length to tell a page too slow to import while hidden.
    it("times the first document without opening a window", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.startForced(0);
        throttle.ended(1200);

        expect(throttle.lastImportMs).toBe(1200);
        expect(throttle.offer("b", 1300, "hidden")).toEqual({ kind: "importNow" });
    });

    it("times each import a push offered", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);
        importFor(throttle, 100, 350);

        expect(throttle.lastImportMs).toBe(250);
    });

    // A shown window is at least as long as the last import, the first document's too.
    it("waits as long as a forced import took for a text that waits when the page is edited", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);
        importFor(throttle, 0, 10);
        throttle.startForced(20);
        throttle.ended(1220);
        throttle.offer("b", 1230, "hidden");

        expect(throttle.pageEdited(1240)).toEqual({ kind: "waitUntil", at: 1240 + 1200 });
    });

    it("keeps the window of the last pushed import across an import that no push offered", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);
        importFor(throttle, 0, 10);
        throttle.startForced(0);
        throttle.offer("b", 20);

        expect(throttle.ended(30)).toEqual({ kind: "waitUntil", at: 10 + IMPORT_THROTTLE_MIN_MS });
    });

    it("leaves a push held behind a forced import to the import already queued for it", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);
        throttle.startForced(0);

        expect(throttle.ended(10)).toBeUndefined();
        expect(throttle.start(10)).toEqual({ item: "a" });
    });

    it.each([
        {
            state: "queued",
            setUp: (throttle: HostImportThrottle<string>) => throttle.offer("a", 0),
        },
        {
            state: "empty",
            setUp: (throttle: HostImportThrottle<string>) => {
                throttle.offer("a", 0);
                importFor(throttle, 0, 10);
            },
        },
    ])("releases nothing when $state", ({ setUp }) => {
        const throttle = new HostImportThrottle<string>();
        setUp(throttle);

        expect(throttle.release()).toBe(false);
    });

    it("starts nothing once the waiting push was cleared", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);

        throttle.clear();

        expect(throttle.isPending).toBe(false);
        expect(throttle.start(5)).toBeUndefined();
        expect(throttle.offer("b", 6)).toEqual({ kind: "importNow" });
    });

    it("opens a hidden page's window at max(4 s, 6 x its last import)", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0, "hidden");
        importFor(throttle, 0, 200);

        expect(throttle.offer("b", 300, "hidden")).toEqual({ kind: "waitUntil", at: 4200 });
    });

    it("widens a hidden page's window to six times an import that took longer than its floor", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0, "hidden");
        throttle.start(0);
        throttle.offer("b", 100, "hidden");

        expect(throttle.ended(1000)).toEqual({ kind: "waitUntil", at: 7000 });
    });

    it("imports the first hidden push of a quiet period at once", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0, "hidden");
        importFor(throttle, 0, 200);

        expect(throttle.offer("b", 200 + HIDDEN_IMPORT_FLOOR_MS, "hidden")).toEqual({
            kind: "importNow",
        });
    });

    it("imports at once on show what waits for a hidden window", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0, "hidden");
        importFor(throttle, 0, 200);
        throttle.offer("b", 300, "hidden");

        expect(throttle.offer("b", 400, "shown")).toEqual({ kind: "importNow" });
        expect(throttle.start(400)).toEqual({ item: "b" });
    });

    it("imports the text that waits on show right after the import that runs then", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0, "hidden");
        throttle.start(0);

        expect(throttle.offer("b", 100, "shown")).toEqual({ kind: "held" });
        expect(throttle.ended(1000)).toEqual({ kind: "importNow" });
    });

    it("counts a push that names no cadence as one to a shown page", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0, "hidden");
        importFor(throttle, 0, 200);

        expect(throttle.offer("b", 300)).toEqual({ kind: "importNow" });
    });

    it("goes back to the shown window once the show's import ran", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0, "hidden");
        importFor(throttle, 0, 200);
        throttle.offer("b", 300, "shown");
        importFor(throttle, 300, 310);

        expect(throttle.offer("c", 320, "shown")).toEqual({
            kind: "waitUntil",
            at: 310 + IMPORT_THROTTLE_MIN_MS,
        });
    });

    it("waits the shown window for the next push after a show that imported nothing", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0, "hidden");
        importFor(throttle, 0, 100);

        expect(throttle.shows("shown")).toBe(true);
        throttle.skipped("shown");

        expect(throttle.shows("shown")).toBe(false);
        expect(throttle.offer("b", 150, "shown")).toEqual({
            kind: "waitUntil",
            at: 100 + IMPORT_THROTTLE_MIN_MS,
        });
    });

    it("waits the hidden window for a push that comes once the page is hidden again", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0, "shown");
        importFor(throttle, 0, 10);

        expect(throttle.offer("b", 20, "hidden")).toEqual({
            kind: "waitUntil",
            at: 10 + HIDDEN_IMPORT_FLOOR_MS,
        });
    });
});

describe("HostImportThrottle on a hidden page edited since its import", () => {
    /** A hidden page whose 1 s import of `a` ended at 1000, as a large diagram's does. */
    function afterHiddenImport(): HostImportThrottle<string> {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0, "hidden");
        importFor(throttle, 0, 1000);
        return throttle;
    }

    it.each([
        { edited: false, expected: { kind: "waitUntil", at: 7000 } },
        { edited: true, expected: { kind: "waitUntil", at: 2000 } },
    ] as const)(
        "answers a hidden push to a page edited: $edited with $expected.kind $expected.at",
        ({ edited, expected }) => {
            const throttle = afterHiddenImport();
            if (edited) throttle.pageEdited(1050);

            expect(throttle.offer("b", 1100, "hidden")).toEqual(expected);
        },
    );

    // The edit's sync goes out first and crosses the waiting text; the host's merge of the two may
    // replace that text within the window.
    it.each([
        { editedAt: 1200, expected: { kind: "waitUntil", at: 2200 } },
        { editedAt: 2000, expected: { kind: "waitUntil", at: 3000 } },
    ] as const)(
        "moves a text that waits for the hidden window to a shown window after an edit at $editedAt",
        ({ editedAt, expected }) => {
            const throttle = afterHiddenImport();
            throttle.offer("b", 1100, "hidden");

            expect(throttle.pageEdited(editedAt)).toEqual(expected);
        },
    );

    it("queues nothing on an edit, so the text waits for a release or the next push", () => {
        const throttle = afterHiddenImport();
        throttle.offer("b", 1100, "hidden");
        throttle.pageEdited(2500);

        expect(throttle.offer("c", 2501, "hidden")).toEqual({ kind: "importNow" });
        expect(throttle.start(2501)).toEqual({ item: "c" });
    });

    it.each([
        { state: "nothing waits", setUp: () => afterHiddenImport() },
        {
            state: "an import is queued",
            setUp: () => {
                const throttle = new HostImportThrottle<string>();
                throttle.offer("a", 0, "hidden");
                return throttle;
            },
        },
        {
            state: "an import runs",
            setUp: () => {
                const throttle = new HostImportThrottle<string>();
                throttle.offer("a", 0, "hidden");
                throttle.start(0);
                throttle.offer("b", 100, "hidden");
                return throttle;
            },
        },
    ])("decides nothing on an edit when $state", ({ setUp }) => {
        expect(setUp().pageEdited(5000)).toBeUndefined();
    });

    it("counts an edit made while nothing waits toward the next push's window", () => {
        const throttle = afterHiddenImport();
        throttle.pageEdited(1050);

        expect(throttle.offer("b", 1100, "hidden")).toEqual({ kind: "waitUntil", at: 2000 });
    });

    it("counts an edit made during an import toward the window after it", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0, "hidden");
        throttle.start(0);
        throttle.pageEdited(500);
        throttle.offer("b", 600, "hidden");

        expect(throttle.ended(1000)).toEqual({ kind: "waitUntil", at: 2000 });
    });

    // The import after an edit may have crossed the edit's sync; the host's merge comes after it.
    it.each([
        { editedBefore: "the import", expected: { kind: "waitUntil", at: 2100 + 300 } },
        { editedBefore: "neither import", expected: { kind: "waitUntil", at: 2100 + 4000 } },
    ] as const)(
        "waits $expected.at for the push after an import when the page was edited before $editedBefore",
        ({ editedBefore, expected }) => {
            const throttle = afterHiddenImport();
            if (editedBefore === "the import") throttle.pageEdited(1050);
            throttle.offer("b", 1100, "hidden");
            throttle.release();
            importFor(throttle, 2000, 2100);

            expect(throttle.offer("c", 2200, "hidden")).toEqual(expected);
        },
    );

    it("goes back to the hidden window once an import that no edit preceded ran", () => {
        const throttle = afterHiddenImport();
        throttle.pageEdited(1050);
        throttle.offer("b", 1100, "hidden");
        throttle.release();
        importFor(throttle, 2000, 2100);
        throttle.offer("c", 2200, "hidden");
        throttle.release();
        importFor(throttle, 2400, 2500);

        expect(throttle.offer("d", 2600, "hidden")).toEqual({
            kind: "waitUntil",
            at: 2500 + HIDDEN_IMPORT_FLOOR_MS,
        });
    });

    it("imports at once on show what waits while the page is edited", () => {
        const throttle = afterHiddenImport();
        throttle.pageEdited(1050);
        throttle.offer("b", 1100, "hidden");
        throttle.release();
        importFor(throttle, 2000, 2100);
        throttle.pageEdited(2150);
        throttle.offer("c", 2200, "hidden");

        expect(throttle.offer("c", 2300, "shown")).toEqual({ kind: "importNow" });
    });
});

describe("HostImportThrottle with the page's own edits", () => {
    interface Text {
        readonly name: string;
        readonly effect: OwnEditsEffect;
    }
    const peers: Text = { name: "peer's", effect: "takesOff" };
    const merged: Text = { name: "merged", effect: "none" };

    /** A page whose import of `lastImportMs` ended at 1000. */
    function afterImport(
        lastImportMs = 10,
        cadence: ImportCadence = "shown",
    ): HostImportThrottle<Text> {
        const throttle = new HostImportThrottle<Text>(({ effect }) => effect);
        throttle.offer({ name: "first", effect: "none" }, 1000 - lastImportMs, cadence);
        importFor(throttle, 1000 - lastImportMs, 1000);
        return throttle;
    }

    it("holds a text that would take an edit off for the limit, though its window passed", () => {
        expect(afterImport().offer(peers, 5000)).toEqual({
            kind: "waitUntil",
            at: 5000 + CROSSING_HOLD_MS,
        });
    });

    it("holds it as long as the last import took when that is longer", () => {
        expect(afterImport(1800).offer(peers, 5000)).toEqual({ kind: "waitUntil", at: 6800 });
    });

    it("counts the limit from the first text it held, whatever replaces that text", () => {
        const throttle = afterImport();
        throttle.offer(peers, 5000);

        expect(throttle.offer(peers, 5600)).toEqual({ kind: "waitUntil", at: 6000 });
        expect(throttle.offer(peers, 6000)).toEqual({ kind: "importNow" });
    });

    it("counts a new limit for the next text it holds after an import", () => {
        const throttle = afterImport();
        throttle.offer(peers, 5000);
        throttle.release();
        importFor(throttle, 6000, 6010);

        expect(throttle.offer(peers, 6400)).toEqual({ kind: "waitUntil", at: 7400 });
    });

    it("counts a new limit once the held text was dropped", () => {
        const throttle = afterImport();
        throttle.offer(peers, 5000);
        throttle.clear();

        expect(throttle.offer(peers, 5900)).toEqual({ kind: "waitUntil", at: 6900 });
    });

    it("imports the merge in the held text's place once its window passed", () => {
        const throttle = afterImport();
        throttle.offer(peers, 5000);

        expect(throttle.offer(merged, 5150)).toEqual({ kind: "importNow" });
        expect(throttle.start(5150)).toEqual({ item: merged });
    });

    it("keeps the window for the merge that takes a held text's place", () => {
        const throttle = afterImport();
        throttle.offer(peers, 1050);

        expect(throttle.offer(merged, 1100)).toEqual({
            kind: "waitUntil",
            at: 1000 + IMPORT_THROTTLE_MIN_MS,
        });
    });

    it("puts a waiting text off for an edit, and no further for the next one", () => {
        const throttle = afterImport();
        throttle.offer(merged, 1050);
        const postponed = {
            kind: "waitUntil",
            at: 1200 + CROSSING_HOLD_MS,
            postpones: true,
        };

        expect(throttle.pageEdited(1200)).toEqual(postponed);
        expect(throttle.pageEdited(1900)).toEqual(postponed);
    });

    it("holds a text a full limit for an edit made after the host answered the one before", () => {
        const throttle = afterImport(1800);
        throttle.offer(peers, 1050);
        throttle.offer(merged, 1300);

        expect(throttle.pageEdited(2700)).toEqual({
            kind: "waitUntil",
            at: 2700 + 1800,
            postpones: true,
        });
    });

    it("puts no text off for a host that names no settled sync", () => {
        const throttle = afterImport();
        throttle.offer({ name: "peer's", effect: "unknown" }, 1050);

        expect(throttle.pageEdited(1200)).toEqual({ kind: "waitUntil", at: 1500 });
    });

    it("decides on a text that waited behind an import when that import ends", () => {
        const throttle = afterImport();
        throttle.offer(merged, 5000);
        throttle.start(5000);
        throttle.offer(peers, 5010);

        expect(throttle.ended(5400)).toEqual({ kind: "waitUntil", at: 5400 + CROSSING_HOLD_MS });
    });

    it("imports a text that brings an edit back at once", () => {
        expect(afterImport().offer({ name: "merged", effect: "bringsBack" }, 1050)).toEqual({
            kind: "importNow",
        });
    });

    it("imports at once on show a text it would hold", () => {
        const throttle = afterImport(10, "hidden");

        expect(throttle.offer(peers, 1050, "shown")).toEqual({ kind: "importNow" });
    });

    it.each(["takesOff", "bringsBack"] as const)(
        "keeps a hidden page's window for a text that $0",
        (effect) => {
            const hidden = { kind: "waitUntil", at: 1000 + HIDDEN_IMPORT_FLOOR_MS };

            expect(afterImport().offer({ name: "text", effect }, 1050, "hidden")).toEqual(hidden);
        },
    );

    it("moves a hidden page's waiting text to a shown window after an edit, not to the limit", () => {
        const throttle = afterImport(10, "hidden");
        throttle.offer(peers, 1050, "hidden");

        expect(throttle.pageEdited(1200)).toEqual({ kind: "waitUntil", at: 1500 });
    });

    describe("once the host settled a sync without a new text", () => {
        it("imports the held text now that it takes no edit off", () => {
            const throttle = afterImport();
            throttle.offer(peers, 5000);
            const answered: Text = { ...peers, effect: "none" };

            expect(throttle.settled(answered, 5200)).toEqual({ kind: "importNow" });
            expect(throttle.start(5200)).toEqual({ item: answered });
        });

        it("holds the text on while it still takes a later edit off", () => {
            const throttle = afterImport();
            throttle.offer(peers, 5000);

            expect(throttle.settled(peers, 5200)).toEqual({ kind: "waitUntil", at: 6000 });
        });

        it("leaves a hidden page's text its deadline", () => {
            const throttle = afterImport(10, "hidden");
            throttle.offer(peers, 1050, "hidden");

            expect(throttle.settled({ ...peers, effect: "none" }, 9000)).toBeUndefined();
        });

        it("decides nothing while an import runs, and hands it to the next one", () => {
            const throttle = afterImport();
            throttle.offer(merged, 5000);
            throttle.start(5000);
            throttle.offer(peers, 5010);

            expect(throttle.settled(merged, 5020)).toBeUndefined();
            expect(throttle.ended(5400)).toEqual({
                kind: "waitUntil",
                at: 5400 + 400,
            });
        });
    });
});

describe("importWindowMs", () => {
    it.each([
        { cadence: "shown", lastImportMs: 100, expected: 300 },
        { cadence: "shown", lastImportMs: 900, expected: 900 },
        { cadence: "hidden", lastImportMs: 100, expected: 4000 },
        { cadence: "hidden", lastImportMs: 666, expected: 4000 },
        { cadence: "hidden", lastImportMs: 1000, expected: 6000 },
    ] as const)(
        "waits $expected ms after a $lastImportMs ms import of a $cadence page",
        ({ cadence, lastImportMs, expected }) => {
            expect(importWindowMs(cadence, lastImportMs)).toBe(expected);
        },
    );
});

describe("importsOnShow", () => {
    it.each([
        { revision: 3, representedRevision: 3, pending: false, expected: false },
        { revision: 4, representedRevision: 3, pending: false, expected: true },
        { revision: 3, representedRevision: 3, pending: true, expected: true },
    ])(
        "imports $expected on a show at revision $revision when the page holds $representedRevision, pending $pending",
        ({ expected, ...page }) => {
            expect(importsOnShow(page)).toBe(expected);
        },
    );
});

describe("repeatsText", () => {
    it.each([
        { settledSync: "page:1", revision: 3, newestText: 3, repeats: true },
        { settledSync: null, revision: 3, newestText: 3, repeats: true },
        { settledSync: undefined, revision: 3, newestText: 3, repeats: false },
        { settledSync: "page:1", revision: 4, newestText: 3, repeats: false },
        { settledSync: null, revision: 0, newestText: undefined, repeats: false },
    ])(
        "says $repeats for a post at $revision with $settledSync settled when the newest text is $newestText",
        ({ repeats, newestText, ...post }) => {
            expect(repeatsText(post, newestText)).toBe(repeats);
        },
    );
});

describe("showsAgain", () => {
    it.each([
        { previous: "hidden", next: "shown", shows: true },
        { previous: "hidden", next: "hidden", shows: false },
        { previous: "shown", next: "shown", shows: false },
        { previous: "shown", next: "hidden", shows: false },
    ] as const)(
        "says a $next push after a $previous one shows the page: $shows",
        ({ previous, next, shows }) => {
            expect(showsAgain(previous, next)).toBe(shows);
        },
    );
});

describe("importCadence", () => {
    it.each([
        { marked: "shown", mergeMayCome: false, cadence: "shown" },
        { marked: "shown", mergeMayCome: true, cadence: "shown" },
        { marked: "hidden", mergeMayCome: false, cadence: "hidden" },
        { marked: "hidden", mergeMayCome: true, cadence: "shown" },
    ] as const)(
        "imports a push marked $marked at the $cadence cadence when its merge may come: $mergeMayCome",
        ({ marked, mergeMayCome, cadence }) => {
            expect(importCadence(marked, mergeMayCome)).toBe(cadence);
        },
    );
});
