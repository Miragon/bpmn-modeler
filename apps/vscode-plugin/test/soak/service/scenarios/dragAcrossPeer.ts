import { renameIn, shapeBoundsIn } from "../../domain/bpmnTextFacts";
import { judgeDragDelta } from "../../domain/dragDelta";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { hasMoved, homeOf, isNamed, towardHome } from "./fixtureElements";
import { watchPeerChange } from "./peerChangeWatch";

/** A drag held while the peer's change to another element is imported and drawn, then dropped. */
export class DragAcrossPeer implements Scenario {
    readonly name = "drag-across-peer";
    readonly freshEditorPerTry = false;

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, observer, tryIndex } = context;
        const { ours, peers } = context.fixture;
        const start = peer.text();
        const before = shapeBoundsIn(start, ours);
        const name = `Across ${tryIndex}`;
        const dy = towardHome(start, ours, "y", homeOf(context, ours).y, 60);
        const scale = await observer.canvasScale();
        const watch = await watchPeerChange(context, { elementId: peers, label: name });
        await gestures.pressOn(ours);
        await gestures.moveBy(0, dy / 2, 3);
        const made = await observer.dragUnderWay();
        watch.write(() => peer.write(renameIn(peer.text(), peers, name)));
        const shown = await watch.shown();
        await gestures.moveBy(0, dy / 2, 3);
        await gestures.release();
        return {
            local: { made, landed: hasMoved(start, ours) },
            peer: { landed: isNamed(peers, name) },
            peerShown: shown.observation,
            dragDelta: (roomText) =>
                judgeDragDelta({
                    before: before ?? homeOf(context, ours),
                    after: shapeBoundsIn(roomText, ours),
                    screenDelta: { dx: 0, dy },
                    scale,
                }),
            findings:
                shown.observation.outcome === "notShown"
                    ? ["the peer's change was not drawn while the drag was held"]
                    : [],
        };
    }
}
