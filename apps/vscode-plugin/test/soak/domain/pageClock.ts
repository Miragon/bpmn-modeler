// The page (VS Code's renderer) and the runner (the container's Node) are two
// processes whose epoch clocks can drift apart over a long run, so the offset
// is measured again before each try from round trips to the page.

/** One round trip: the runner's time before and after, the page's time in between. */
export interface ClockSample {
    readonly sentAt: number;
    readonly pageAt: number;
    readonly receivedAt: number;
}

/** The page's clock minus the runner's, within ± `uncertaintyMs`. */
export interface PageClockOffset {
    readonly offsetMs: number;
    readonly uncertaintyMs: number;
}

export function pageClockOffset(samples: readonly ClockSample[]): PageClockOffset | null {
    if (samples.length === 0) return null;
    const tightest = samples.reduce((best, sample) =>
        sample.receivedAt - sample.sentAt < best.receivedAt - best.sentAt ? sample : best,
    );
    return {
        offsetMs: tightest.pageAt - (tightest.sentAt + tightest.receivedAt) / 2,
        uncertaintyMs: (tightest.receivedAt - tightest.sentAt) / 2,
    };
}

export function toRunnerTime(pageAt: number, offset: PageClockOffset): number {
    return pageAt - offset.offsetMs;
}

/** From the write to the page's time, to 0.1 ms; `null` when the clocks put it before the write. */
export function shownMs(
    writtenAt: number,
    paintedAtPage: number,
    offset: PageClockOffset,
): number | null {
    const elapsed = toRunnerTime(paintedAtPage, offset) - writtenAt;
    if (elapsed < -offset.uncertaintyMs) return null;
    return Math.max(0, Math.round(elapsed * 10) / 10);
}
