// The race band of design-iq#521: VS Code refuses whichever of two writes to the
// same document comes second within the round trip to its main thread, a few
// ms. The aim sweeps the peer's arrival across that window around our write.

/** Wanted offsets of the peer's change event after our write's change event. */
export const BAND_TARGETS_MS: readonly number[] = [-3, -2, -1, 0, 1, 2, 3];

const RECENT_SAMPLES = 10;

/** How much later than its fire delay the peer's change arrives, relative to our write. */
export interface RaceAim {
    readonly bias: number;
    readonly samples: readonly number[];
}

export const INITIAL_AIM: RaceAim = { bias: 0, samples: [] };

function median(values: readonly number[]): number {
    const sorted = [...values].sort((left, right) => left - right);
    return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Milliseconds from the release of our drag to the peer's write. Negative:
 * the peer writes first and the release follows that much later.
 */
export function nextFireDelay(aim: RaceAim, tryIndex: number): number {
    return BAND_TARGETS_MS[tryIndex % BAND_TARGETS_MS.length] - aim.bias;
}

/** The aim after a try that fired at `fireDelayMs` and measured `offsetMs`, or nothing. */
export function aimAfter(aim: RaceAim, fireDelayMs: number, offsetMs: number | null): RaceAim {
    if (offsetMs === null) return aim;
    const samples = [...aim.samples, offsetMs - fireDelayMs].slice(-RECENT_SAMPLES);
    return { bias: median(samples), samples };
}

export type Crossing = "before" | "inBand" | "after" | "unknown";

/** Where the peer's change crossed our write; a designIQ refusal is a hit whatever the offset. */
export function classifyCrossing({
    offsetMs,
    designIqRefused,
}: {
    readonly offsetMs: number | null;
    readonly designIqRefused: boolean;
}): Crossing {
    if (designIqRefused) return "inBand";
    if (offsetMs === null) return "unknown";
    return offsetMs < 0 ? "before" : "after";
}

/** The rule of three: 0 events in n tries bound the rate at 3/n with 95 % confidence. */
export function zeroEventUpperBound(tries: number): number | null {
    return tries > 0 ? Math.min(1, 3 / tries) : null;
}

/**
 * The peer's change event minus our write's, both stamped by the extension
 * host, so no two clocks are compared. `null` when either never reached the
 * document, as when VS Code refused it.
 */
export function offsetOf(
    changes: readonly { readonly at: number; readonly text: string }[],
    isOurs: (text: string) => boolean,
    isPeers: (text: string) => boolean,
): number | null {
    const ours = changes.find(({ text }) => isOurs(text));
    const peers = changes.find(({ text }) => isPeers(text));
    return ours && peers ? peers.at - ours.at : null;
}
