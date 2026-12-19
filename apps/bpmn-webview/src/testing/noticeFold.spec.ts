import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { NOTICE_DELAY_MS, NOTICE_REOPEN_AFTER_MS, NoticeFold } from "./noticeFold";

type FoldStep =
    | { readonly add: number; readonly expect: { readonly kind: string; readonly dueAt?: number } }
    | { readonly open: number; readonly expect: number | null }
    | { readonly close: number };

// The core's DroppedEditFold answers the same rows: droppedEditFold.spec.ts in libs/modeler-core.
const TABLE = JSON.parse(
    readFileSync(
        resolve(
            __dirname,
            "../../../../libs/modeler-core/src/editorSession/domain/droppedEditFold.cases.json",
        ),
        "utf8",
    ),
) as {
    readonly noticeDelayMs: number;
    readonly noticeReopenAfterMs: number;
    readonly cases: ReadonlyArray<{ readonly name: string; readonly steps: readonly FoldStep[] }>;
};

describe("the emulated host's fold of dropped edits into notices", () => {
    it("has the core's delays", () => {
        expect([NOTICE_DELAY_MS, NOTICE_REOPEN_AFTER_MS]).toEqual([
            TABLE.noticeDelayMs,
            TABLE.noticeReopenAfterMs,
        ]);
    });

    it.each(TABLE.cases)("$name", ({ steps }) => {
        const fold = new NoticeFold<string>();
        const noticeIds: number[] = [];
        steps.forEach((step, index) => {
            if ("add" in step) {
                expect(fold.add(`drop ${index}`, step.add)).toEqual(step.expect);
            } else if ("open" in step) {
                const opened = fold.open(step.open);
                if (opened) noticeIds.push(opened.noticeId);
                expect(opened?.items.length ?? null).toBe(step.expect);
            } else {
                fold.close(noticeIds[step.close - 1]);
            }
        });
    });

    it("holds the window's drops in order", () => {
        const fold = new NoticeFold<string>();
        fold.add("first", 0);
        fold.add("second", 10);

        expect(fold.open(NOTICE_DELAY_MS)?.items).toEqual(["first", "second"]);
    });
});
