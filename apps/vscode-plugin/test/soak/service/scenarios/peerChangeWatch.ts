import { pageClockOffset } from "../../domain/pageClock";
import {
    type PeerChangeSighting,
    type PeerChangeWatch,
    type PeerShownObservation,
    peerShownObservation,
} from "../../domain/peerShown";
import type { TryContext } from "../Scenario";

const CLOCK_SAMPLES = 3;

interface PeerShown {
    readonly observation: PeerShownObservation;
    readonly sighting: PeerChangeSighting | null;
}

export interface PeerChangeWatcher {
    /** Runs the peer's write and keeps its time. */
    write(writeChange: () => number): void;
    /** Waits until the page drew the change, or `timeoutMs`. */
    shown(timeoutMs?: number): Promise<PeerShown>;
}

/**
 * Armed before the gesture, so nothing sits between the last key and the
 * write; the clock samples are taken then too, a few ms before the change.
 */
export async function watchPeerChange(
    context: TryContext,
    watch: PeerChangeWatch,
): Promise<PeerChangeWatcher> {
    const { observer } = context;
    const offset = pageClockOffset(await observer.pageClockSamples(CLOCK_SAMPLES));
    await observer.armPeerChangeWatch(watch);
    let writtenAt: number | null = null;
    return {
        write(writeChange) {
            writtenAt = writeChange();
        },
        async shown(timeoutMs = context.peerShownWaitMs) {
            if (writtenAt === null)
                throw new Error("the peer's change was waited for before it was written");
            let sighting: PeerChangeSighting | null = null;
            await context.waitFor(async () => {
                sighting = await observer.peerChangeSighting();
                return sighting?.paintedAt != null;
            }, timeoutMs);
            return { observation: peerShownObservation({ writtenAt, sighting, offset }), sighting };
        },
    };
}
