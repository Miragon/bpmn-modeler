import { renameIn, shapeBoundsIn } from "../../domain/bpmnTextFacts";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { END_EVENT, hasMoved, isNamed, labelDrawn, PEERS } from "./fixtureElements";

/** Our drag, then the peer's change on top of it, then Ctrl+Z: what does it take back? */
export class UndoAfterPeer implements Scenario {
    readonly name = "undo-after-peer";
    // A new editor and `files.restoreUndoStack: false` start every try with an empty undo stack.
    readonly freshEditorPerTry = true;

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, tryIndex } = context;
        const start = peer.text();
        const startY = shapeBoundsIn(start, END_EVENT)?.y;
        const { made } = await gestures.drag(END_EVENT, 0, 40);
        const reached = await context.waitFor(
            async () => hasMoved(start, END_EVENT)(peer.text()),
            3_000,
        );
        await context.settle();
        const name = `Peer undo ${tryIndex}`;
        peer.write(renameIn(peer.text(), PEERS, name));
        await labelDrawn(context, PEERS, name);
        await context.settle();
        await gestures.clickEmptyCanvas();
        await gestures.press("Control+Z");
        await context.settle();
        const room = peer.text();
        return {
            local: { made, landed: () => reached },
            peer: { landed: isNamed(PEERS, name) },
            undo: {
                localUndone: reached && shapeBoundsIn(room, END_EVENT)?.y === startY,
                peerReverted: !isNamed(PEERS, name)(room),
            },
        };
    }
}
