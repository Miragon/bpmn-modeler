import type { PeerChangeSighting } from "./peerShown";
import { nextFireDelay, offsetOf, type RaceAim } from "./raceAim";

// panel-typing aims the peer's change into the window between our last key
// and the panel's commit, which its debounce opens. The soak cannot import the
// product's constant (see bpmnTextFacts.ts); a spec keeps the two equal.
export const PANEL_DEBOUNCE_MS = 600;

/** Wanted times from our last key to the peer's change drawn on our canvas. */
export const PANEL_WINDOW_TARGETS_MS: readonly number[] = [50, 150, 250, 350, 450];

/**
 * `crossed`: the peer's change was drawn while our typed value waited in the
 * field and not yet in the model. `fieldRedrawn`: the field had our whole
 * value, but showed another when the peer's change was drawn. The others say
 * why a try did not cross.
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
