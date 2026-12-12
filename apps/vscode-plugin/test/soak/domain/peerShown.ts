import { type PageClockOffset, shownMs } from "./pageClock";

/** How long a scenario waits for the peer's change to be drawn. */
export const PEER_SHOWN_WAIT_MS = 3_000;

/** The page waits for this element's label, or for the panel's crossing with it. */
export interface PeerChangeWatch {
    readonly elementId: string;
    readonly label: string;
    /** Also records the panel's Name field and our element's label as painted with the peer's change. */
    readonly panel?: { readonly oursId: string };
}

/** What the page saw, on the page's clock. */
export interface PeerChangeSighting {
    /** The mutation that drew the label. */
    readonly domAt: number;
    /** The next frame after it, as near the paint as a page can tell; `null` while not yet run. */
    readonly paintedAt: number | null;
    /**
     * Read at `paintedAt`, not at the mutation: the mutation can fire mid-import,
     * before the editor puts the selection back, when the panel shows the process.
     */
    readonly panelValue?: string | null;
    readonly oursLabel?: string | null;
    /** The last input event of the panel's Name field before the drawn change. */
    readonly lastPanelInputAt?: number | null;
    /** The field's value after that input event. */
    readonly lastPanelInputValue?: string | null;
}

/** `clockUnusable`: drawn, but the time cannot be told, so it counts in no statistic. */
export type PeerShownOutcome = "shown" | "notShown" | "clockUnusable";

export interface PeerShownObservation {
    /** On the runner's clock. */
    readonly writtenAt: number;
    readonly shownMs: number | null;
    /** To the mutation that drew it, before the paint. */
    readonly domMs: number | null;
    readonly clockUncertaintyMs: number | null;
    readonly outcome: PeerShownOutcome;
}

export function peerShownObservation({
    writtenAt,
    sighting,
    offset,
}: {
    readonly writtenAt: number;
    readonly sighting: PeerChangeSighting | null;
    readonly offset: PageClockOffset | null;
}): PeerShownObservation {
    const unmeasured = {
        writtenAt,
        shownMs: null,
        domMs: null,
        clockUncertaintyMs: offset?.uncertaintyMs ?? null,
    };
    if (sighting === null || sighting.paintedAt === null) {
        return { ...unmeasured, outcome: "notShown" };
    }
    const shown = offset ? shownMs(writtenAt, sighting.paintedAt, offset) : null;
    if (offset === null || shown === null) return { ...unmeasured, outcome: "clockUnusable" };
    return {
        writtenAt,
        shownMs: shown,
        domMs: shownMs(writtenAt, sighting.domAt, offset),
        clockUncertaintyMs: offset.uncertaintyMs,
        outcome: "shown",
    };
}
