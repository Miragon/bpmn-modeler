// Criterion 1 of #2008 times a lost edit's notice. The drop's log line is
// stamped by the extension host's wall clock, to the millisecond; the notice
// by the workbench renderer's clock when the toast enters its DOM; the
// gesture by the runner. Each is put on the runner's clock first.

import { isOurDroppedEditNotice } from "./noticeKinds";
import { toTenthMs } from "./milliseconds";
import { type PageClockOffset, toRunnerTime } from "./pageClock";
import type { SeenNotice } from "./tryObservation";

/** A log line's millisecond is cut, not rounded: the call fell somewhere in it. */
const LOG_RESOLUTION_MS = 1;

export interface LostEditClocks {
    /**
     * Around the key that ended the edit. Counting from its start is
     * conservative: the page sends the edit only after the key reached it.
     */
    readonly gesture: { readonly startedAt: number; readonly endedAt: number };
    /** The workbench renderer's clock minus the runner's. */
    readonly workbench: PageClockOffset | null;
    /** The extension host's `Date.now()` minus the runner's clock. */
    readonly hostWall: PageClockOffset | null;
}

export type LostEditTiming =
    | {
          readonly outcome: "timed";
          readonly dropToNoticeMs: number;
          readonly gestureToNoticeMs: number;
          /** Both clocks' uncertainties and the log's resolution, ± ms. */
          readonly uncertaintyMs: number;
          /** The notice timed, so its naming is judged on the same one. */
          readonly noticeText: string;
      }
    | { readonly outcome: "noDrop" | "noNotice" | "clockUnusable" };

/**
 * The first of our dropped-edit notices at or after the drop. A notice
 * earlier than the drop by more than the clocks can be off means the clocks
 * cannot be trusted for this try.
 */
export function lostEditTiming({
    dropAt,
    notices,
    clocks,
}: {
    /** The drop's log line, epoch ms on the extension host's clock; `null` when no drop was logged. */
    readonly dropAt: number | null;
    readonly notices: readonly SeenNotice[];
    readonly clocks: LostEditClocks;
}): LostEditTiming {
    if (dropAt === null) return { outcome: "noDrop" };
    const ours = notices.filter(isOurDroppedEditNotice);
    if (ours.length === 0) return { outcome: "noNotice" };
    const { workbench, hostWall } = clocks;
    if (workbench === null || hostWall === null) return { outcome: "clockUnusable" };
    const uncertaintyMs = workbench.uncertaintyMs + hostWall.uncertaintyMs + LOG_RESOLUTION_MS / 2;
    const droppedAt = toRunnerTime(dropAt + LOG_RESOLUTION_MS / 2, hostWall);
    const shown = ours
        .map(({ at, text }) => ({ shownAt: toRunnerTime(at, workbench), text }))
        .find(({ shownAt }) => shownAt >= droppedAt - uncertaintyMs);
    if (shown === undefined) return { outcome: "clockUnusable" };
    return {
        outcome: "timed",
        dropToNoticeMs: toTenthMs(Math.max(0, shown.shownAt - droppedAt)),
        gestureToNoticeMs: toTenthMs(shown.shownAt - clocks.gesture.startedAt),
        uncertaintyMs: toTenthMs(uncertaintyMs),
        noticeText: shown.text,
    };
}

/** The notice whose naming criteria 1 and 3 judge: the one timed, else the try's first of ours. */
export function judgedNoticeOf(
    timing: LostEditTiming | null,
    notices: readonly { readonly text: string }[],
): string | null {
    if (timing?.outcome === "timed") return timing.noticeText;
    return notices.find(isOurDroppedEditNotice)?.text ?? null;
}
