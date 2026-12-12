import type { PeerChangeSighting } from "./peerShown";
import { nextFireDelay, offsetOf, type RaceAim } from "./raceAim";

// panel-typing aims the peer's change into the window between our last key
// and the panel's commit, which its debounce opens. The soak cannot import the
// product's constant (see bpmnTextFacts.ts); a spec keeps the two equal.
export const PANEL_DEBOUNCE_MS = 600;

/** Wanted times from our last key to the peer's change drawn on our canvas. */
export const PANEL_WINDOW_TARGETS_MS: readonly number[] = [50, 150, 250, 350, 450];

/**
 * When the peer's change was painted, measured against our typing. The two
 * `crossed…` kinds are crossings: the change was painted while our whole typed
 * value waited in the debounce, not yet in the model. `crossedFieldKept`: the
 * painted field showed our value; `crossedFieldReplaced`: it showed another,
 * such as the old name for the frame before the editor puts the input back.
 * Whether the value was lost is the room's to tell.
 */
export type PanelTiming =
    | "crossedFieldKept"
    | "crossedFieldReplaced"
    | "committedBeforePeer"
    | "peerBeforeTyped"
    | "notShown";

const squash = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, "");

export function classifyPanelTiming({
    typed,
    sighting,
}: {
    readonly typed: string;
    readonly sighting: PeerChangeSighting | null;
}): PanelTiming {
    if (sighting === null || sighting.paintedAt === null) return "notShown";
    if (squash(sighting.oursLabel) === squash(typed)) return "committedBeforePeer";
    if (sighting.panelValue === typed) return "crossedFieldKept";
    return sighting.lastPanelInputValue === typed ? "crossedFieldReplaced" : "peerBeforeTyped";
}

export function isPanelCrossing(timing: PanelTiming): boolean {
    return timing === "crossedFieldKept" || timing === "crossedFieldReplaced";
}

/** On a crossing the peer's change reaches the document before ours; `true` where the order cannot be told. */
export function documentOrderAgrees(
    changes: readonly { readonly at: number; readonly text: string }[],
    isOurs: (text: string) => boolean,
    isPeers: (text: string) => boolean,
): boolean {
    const offset = offsetOf(changes, isOurs, isPeers);
    return offset === null || offset < 0;
}

/** Milliseconds from our last key to the peer's write. */
export function nextPanelWriteDelay(aim: RaceAim, tryIndex: number): number {
    return Math.max(0, nextFireDelay(aim, tryIndex, PANEL_WINDOW_TARGETS_MS));
}

export function panelCrossingFindings({
    timing,
    changes,
    isOurs,
    isPeers,
}: {
    readonly timing: PanelTiming;
    readonly changes: readonly { readonly at: number; readonly text: string }[];
    readonly isOurs: (text: string) => boolean;
    readonly isPeers: (text: string) => boolean;
}): string[] {
    return isPanelCrossing(timing) && !documentOrderAgrees(changes, isOurs, isPeers)
        ? ["panel crossing: page and document order disagree"]
        : [];
}
