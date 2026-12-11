import { renameIn } from "../../domain/bpmnTextFacts";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import {
    hasMoved,
    isNamed,
    labelDrawn,
    OURS,
    OURS_HOME,
    PEERS,
    towardHome,
} from "./fixtureElements";

/** A drag held while the peer's change to another element is imported and drawn, then dropped. */
export class DragAcrossPeer implements Scenario {
    readonly name = "drag-across-peer";
    readonly freshEditorPerTry = false;

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, observer, tryIndex } = context;
        const start = peer.text();
        const name = `Across ${tryIndex}`;
        const dy = towardHome(start, OURS, "y", OURS_HOME.y, 60);
        await gestures.pressOn(OURS);
        await gestures.moveBy(0, dy / 2, 3);
        const made = await observer.dragUnderWay();
        peer.write(renameIn(peer.text(), PEERS, name));
        const drawn = await labelDrawn(context, PEERS, name);
        await gestures.moveBy(0, dy / 2, 3);
        await gestures.release();
        return {
            local: { made, landed: hasMoved(start, OURS) },
            peer: { landed: isNamed(PEERS, name) },
            findings: drawn ? [] : ["the peer's change was not drawn while the drag was held"],
        };
    }
}
