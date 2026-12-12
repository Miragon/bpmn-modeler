import { renameIn } from "../../domain/bpmnTextFacts";
import { aimAfter, INITIAL_AIM, nextFireDelay, offsetOf, type RaceAim } from "../../domain/raceAim";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { hasMoved, homeOf, isNamed, towardHome } from "./fixtureElements";
import { waitPrecisely } from "./precisely";

/**
 * design-iq#521: our drag's write and the peer's rename reach VS Code within
 * a few ms of each other, and VS Code refuses the second. The aim follows the
 * measured offset of each try.
 */
export class RaceBand implements Scenario {
    readonly name = "race-band";
    readonly freshEditorPerTry = false;
    private aim: RaceAim = INITIAL_AIM;

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, observer, tryIndex } = context;
        const { ours, peers } = context.fixture;
        const start = peer.text();
        const name = `Race ${tryIndex}`;
        // From the room as the peer holds it when it writes: a text taken before
        // our drag would carry the old position back as the peer's change.
        const writeRename = () => peer.write(renameIn(peer.text(), peers, name));
        const fireDelayMs = Math.round(nextFireDelay(this.aim, tryIndex) * 10) / 10;
        await gestures.pressOn(ours);
        await gestures.moveBy(towardHome(start, ours, "x", homeOf(context, ours).x, 40), 0, 10);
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
        const moved = hasMoved(start, ours);
        const renamed = isNamed(peers, name);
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
