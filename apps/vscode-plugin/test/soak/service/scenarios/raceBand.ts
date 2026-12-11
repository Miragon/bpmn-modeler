import { renameIn } from "../../domain/bpmnTextFacts";
import { aimAfter, INITIAL_AIM, nextFireDelay, offsetOf, type RaceAim } from "../../domain/raceAim";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { hasMoved, isNamed, OURS, OURS_HOME, PEERS, towardHome } from "./fixtureElements";

/** Waits on the event loop, so Playwright's and the peer's sockets keep flowing. */
function waitPrecisely(now: () => number, ms: number): Promise<void> {
    const until = now() + ms;
    return new Promise((done) => {
        const spin = () => (now() >= until ? done() : setImmediate(spin));
        spin();
    });
}

/**
 * design-iq#521: our drag's write and the peer's rename reach VS Code within
 * a few ms of each other, and VS Code refuses the second. The aim follows the
 * measured offset of each try.
 */
export class RaceBand implements Scenario {
    readonly name = "race-band";
    readonly freshEditorPerTry = false;
    private aim: RaceAim = INITIAL_AIM;

    async act({ peer, gestures, observer, tryIndex }: TryContext): Promise<TryOutcome> {
        const start = peer.text();
        const name = `Race ${tryIndex}`;
        // From the room as the peer holds it when it writes: a text taken before
        // our drag would carry the old position back as the peer's change.
        const writeRename = () => peer.write(renameIn(peer.text(), PEERS, name));
        const fireDelayMs = Math.round(nextFireDelay(this.aim, tryIndex) * 10) / 10;
        await gestures.pressOn(OURS);
        await gestures.moveBy(towardHome(start, OURS, "x", OURS_HOME.x, 40), 0, 10);
        const made = await observer.dragUnderWay();
        if (fireDelayMs < 0) {
            writeRename();
            await waitPrecisely(() => observer.now(), -fireDelayMs);
            await gestures.release();
        } else {
            const releasing = gestures.release();
            await waitPrecisely(() => observer.now(), fireDelayMs);
            writeRename();
            await releasing;
        }
        const moved = hasMoved(start, OURS);
        const renamed = isNamed(PEERS, name);
        return {
            local: { made, landed: moved },
            peer: { landed: renamed },
            race: ({ changes }) => {
                const offsetMs = offsetOf(changes, moved, renamed);
                this.aim = aimAfter(this.aim, fireDelayMs, offsetMs);
                return {
                    fireDelayMs,
                    offsetMs: offsetMs === null ? null : Math.round(offsetMs * 10) / 10,
                };
            },
        };
    }
}
