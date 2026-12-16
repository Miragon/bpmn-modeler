import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { DroppedEdit } from "./droppedEdit";
import { DroppedEditFold, NOTICE_DELAY_MS, NOTICE_REOPEN_AFTER_MS } from "./droppedEditFold";

type FoldStep =
    | { readonly add: number; readonly expect: { readonly kind: string; readonly dueAt?: number } }
    | { readonly open: number; readonly expect: number | null }
    | { readonly close: number };

// The emulated host in apps/bpmn-webview restates this fold (noticeFold.ts) and runs these rows too.
const TABLE = JSON.parse(
    readFileSync(resolve(__dirname, "droppedEditFold.cases.json"), "utf8"),
) as {
    readonly noticeDelayMs: number;
    readonly noticeReopenAfterMs: number;
    readonly cases: ReadonlyArray<{ readonly name: string; readonly steps: readonly FoldStep[] }>;
};

const STALE: DroppedEdit = { cause: "staleRevision" };
const REFUSED: DroppedEdit = { cause: "writeRefused" };

/** Feeds drops at the given times and opens each notice when its window is due. */
function noticesFor(dropTimes: readonly number[]): DroppedEdit[][] {
    const fold = new DroppedEditFold();
    const notices: DroppedEdit[][] = [];
    let dueAt: number | undefined;
    const openDue = (now: number) => {
        if (dueAt === undefined || dueAt > now) return;
        const opened = fold.open(dueAt);
        dueAt = undefined;
        if (opened) {
            notices.push([...opened.drops]);
            // A host that answers at once, as a closed notification does.
            fold.close(opened.noticeId);
        }
    };
    for (const time of dropTimes) {
        openDue(time - 1);
        const admission = fold.add(STALE, time);
        if (admission.kind === "openWindow") dueAt = admission.dueAt;
    }
    openDue(Number.POSITIVE_INFINITY);
    return notices;
}

describe("DroppedEditFold", () => {
    it("has the case table's delays", () => {
        expect([NOTICE_DELAY_MS, NOTICE_REOPEN_AFTER_MS]).toEqual([
            TABLE.noticeDelayMs,
            TABLE.noticeReopenAfterMs,
        ]);
    });

    it.each(TABLE.cases)("$name", ({ steps }) => {
        const fold = new DroppedEditFold();
        const noticeIds: number[] = [];
        for (const step of steps) {
            if ("add" in step) {
                expect(fold.add(STALE, step.add)).toEqual(step.expect);
            } else if ("open" in step) {
                const opened = fold.open(step.open);
                if (opened) noticeIds.push(opened.noticeId);
                expect(opened?.drops.length ?? null).toBe(step.expect);
            } else {
                fold.close(noticeIds[step.close - 1]);
            }
        }
    });

    it("is due one second after the first drop of a window", () => {
        const fold = new DroppedEditFold();

        expect(fold.add(STALE, 5_000)).toEqual({
            kind: "openWindow",
            dueAt: 5_000 + NOTICE_DELAY_MS,
        });
        expect(NOTICE_DELAY_MS).toBeLessThanOrEqual(1_000);
    });

    it.each<[string, number[]]>([
        ["5 drops 200 ms apart", [0, 200, 400, 600, 800]],
        ["5 drops 249 ms apart", [0, 249, 498, 747, 996]],
        ["5 drops 250 ms apart", [0, 250, 500, 750, 1_000]],
        ["an uneven burst", [0, 10, 20, 30, 900]],
    ])("folds a burst of %s, all within a second, into one notice", (_case, times) => {
        expect(noticesFor(times)).toEqual([[STALE, STALE, STALE, STALE, STALE]]);
    });

    it("opens a second notice for a drop after the first notice closed", () => {
        expect(noticesFor([0, 3_000])).toEqual([[STALE], [STALE]]);
    });

    it("holds every drop of the window, in order", () => {
        const fold = new DroppedEditFold();
        fold.add(STALE, 0);
        expect(fold.add(REFUSED, 100)).toEqual({ kind: "joinWindow" });

        expect(fold.open(NOTICE_DELAY_MS)?.drops).toEqual([STALE, REFUSED]);
    });

    it("opens no second notice while one is open, and does again 30 s after it opened", () => {
        const fold = new DroppedEditFold();
        fold.add(STALE, 0);
        const opened = fold.open(NOTICE_DELAY_MS)!;

        expect(fold.add(STALE, NOTICE_DELAY_MS + 10)).toEqual({ kind: "coveredByOpenNotice" });
        expect(fold.add(STALE, NOTICE_DELAY_MS + NOTICE_REOPEN_AFTER_MS - 1)).toEqual({
            kind: "coveredByOpenNotice",
        });
        const reopenAt = NOTICE_DELAY_MS + NOTICE_REOPEN_AFTER_MS;
        expect(fold.add(STALE, reopenAt)).toEqual({
            kind: "openWindow",
            dueAt: reopenAt + NOTICE_DELAY_MS,
        });

        fold.close(opened.noticeId);
        expect(fold.open(reopenAt + NOTICE_DELAY_MS)?.drops).toEqual([STALE]);
    });

    it("lets a drop open a window again once the open notice closed", () => {
        const fold = new DroppedEditFold();
        fold.add(STALE, 0);
        const opened = fold.open(NOTICE_DELAY_MS)!;
        fold.close(opened.noticeId);

        expect(fold.add(STALE, NOTICE_DELAY_MS + 10).kind).toBe("openWindow");
    });

    it("ignores the close of a notice a newer one replaced", () => {
        const fold = new DroppedEditFold();
        fold.add(STALE, 0);
        const first = fold.open(NOTICE_DELAY_MS)!;
        const reopenAt = NOTICE_DELAY_MS + NOTICE_REOPEN_AFTER_MS;
        fold.add(STALE, reopenAt);
        fold.open(reopenAt + NOTICE_DELAY_MS);

        fold.close(first.noticeId);

        expect(fold.add(STALE, reopenAt + NOTICE_DELAY_MS + 10)).toEqual({
            kind: "coveredByOpenNotice",
        });
    });

    it("ignores a second close of the same notice", () => {
        const fold = new DroppedEditFold();
        fold.add(STALE, 0);
        const opened = fold.open(NOTICE_DELAY_MS)!;
        fold.close(opened.noticeId);

        expect(() => fold.close(opened.noticeId)).not.toThrow();
        expect(fold.isIdle()).toBe(true);
    });

    it("opens nothing without a window", () => {
        expect(new DroppedEditFold().open(0)).toBeUndefined();
    });

    it("is idle only with no window and no open notice", () => {
        const fold = new DroppedEditFold();
        expect(fold.isIdle()).toBe(true);
        fold.add(STALE, 0);
        expect(fold.isIdle()).toBe(false);
        const opened = fold.open(NOTICE_DELAY_MS)!;
        expect(fold.isIdle()).toBe(false);
        fold.close(opened.noticeId);
        expect(fold.isIdle()).toBe(true);
    });
});
