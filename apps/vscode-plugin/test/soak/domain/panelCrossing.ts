import type { PeerChangeSighting } from "./peerShown";
import { nextFireDelay, offsetOf, type RaceAim } from "./raceAim";

// panel-typing aims the peer's change into the window between our last key
// and the panel's commit, which its debounce opens. The soak cannot import the
// product's constant (see bpmnTextFacts.ts); a spec keeps the two equal.
export const PANEL_DEBOUNCE_MS = 600;

/** Wanted times from our last key to the peer's change drawn on our canvas. */
export const PANEL_WINDOW_TARGETS_MS: readonly number[] = [50, 150, 250, 350, 450];

/**
 * Both `crossed` and `fieldRedrawn` are crossings: the peer's change was drawn
 * while our whole typed value waited in the debounce, not yet in the model.
 * `crossed`: the field still showed our value then; `fieldRedrawn`: it showed
 * another. The others say why a try did not cross.
 */
export type PanelCrossing =
    "crossed" | "peerBeforeTyped" | "fieldRedrawn" | "committedBeforePeer" | "notShown";

const squash = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, "");

export function classifyPanelCrossing({
    typed,
    sighting,
}: {
    readonly typed: string;
    readonly sighting: PeerChangeSighting | null;
}): PanelCrossing {
    if (sighting === null || sighting.paintedAt === null) return "notShown";
    if (squash(sighting.oursLabel) === squash(typed)) return "committedBeforePeer";
    if (sighting.panelValue === typed) return "crossed";
    return sighting.lastPanelInputValue === typed ? "fieldRedrawn" : "peerBeforeTyped";
}

export function isPanelCrossing(crossing: PanelCrossing): boolean {
    return crossing === "crossed" || crossing === "fieldRedrawn";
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
    crossing,
    changes,
    isOurs,
    isPeers,
}: {
    readonly crossing: PanelCrossing;
    readonly changes: readonly { readonly at: number; readonly text: string }[];
    readonly isOurs: (text: string) => boolean;
    readonly isPeers: (text: string) => boolean;
}): string[] {
    return isPanelCrossing(crossing) && !documentOrderAgrees(changes, isOurs, isPeers)
        ? ["panel crossing: page and document order disagree"]
        : [];
}
