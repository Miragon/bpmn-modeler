import { describe, expect, it } from "vitest";

import { HostImportThrottle, IMPORT_THROTTLE_MIN_MS } from "./importThrottle";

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
        throttle.startForced();

        expect(throttle.offer("a", 5)).toEqual({ kind: "held" });
        expect(throttle.ended(20)).toEqual({ kind: "importNow" });
        expect(throttle.start(20)).toEqual({ item: "a" });
    });

    it("opens no window after the first document", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.startForced();
        throttle.ended(20);

        expect(throttle.offer("a", 21)).toEqual({ kind: "importNow" });
    });

    it("keeps the window of the last pushed import across an import that no push offered", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);
        importFor(throttle, 0, 10);
        throttle.startForced();
        throttle.offer("b", 20);

        expect(throttle.ended(30)).toEqual({ kind: "waitUntil", at: 10 + IMPORT_THROTTLE_MIN_MS });
    });

    it("leaves a push held behind a forced import to the import already queued for it", () => {
        const throttle = new HostImportThrottle<string>();
        throttle.offer("a", 0);
        throttle.startForced();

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
});
