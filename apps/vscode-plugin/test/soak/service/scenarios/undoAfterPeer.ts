import { renameIn, shapeBoundsIn } from "../../domain/bpmnTextFacts";
import type { OwnEditUndoObservation } from "../../domain/tryObservation";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { END_EVENT, hasMoved, isNamed, labelDrawn, OURS, PEERS } from "./fixtureElements";

/**
 * Our drag, then the peer's change on top of it, then Ctrl+Z: what does it take back?
 * Then a drag of ours on top and Ctrl+Z again: undoing it shows the key reached the editor.
 */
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
        const peerKept = isNamed(PEERS, name);
        peer.write(renameIn(peer.text(), PEERS, name));
        await labelDrawn(context, PEERS, name);
        await context.settle();
        await gestures.clickEmptyCanvas();
        const beforeKey = peer.text();
        const peerBeforeKey = peerKept(beforeKey);
        const movedBeforeKey = shapeBoundsIn(beforeKey, END_EVENT)?.y !== startY;
        await gestures.press("Control+Z");
        await context.settle();
        const room = peer.text();
        return {
            local: { made, landed: () => reached },
            peer: { landed: peerKept },
            undo: {
                localUndone:
                    reached && movedBeforeKey && shapeBoundsIn(room, END_EVENT)?.y === startY,
                peerReverted: peerBeforeKey && !peerKept(room),
            },
            undoAfterOwnEdit: await this.undoOwnEdit(context, peerKept),
            findings: peerBeforeKey ? [] : ["the peer's change was not in the room before Ctrl+Z"],
        };
    }

    private async undoOwnEdit(
        context: TryContext,
        peerKept: (text: string) => boolean,
    ): Promise<OwnEditUndoObservation> {
        const { peer, gestures } = context;
        const beforeEdit = peer.text();
        const ownEditIn = hasMoved(beforeEdit, OURS);
        await gestures.drag(OURS, 0, 40);
        await context.waitFor(async () => ownEditIn(peer.text()), 3_000);
        await context.settle();
        await gestures.clickEmptyCanvas();
        const beforeKey = peer.text();
        const localInRoom = ownEditIn(beforeKey);
        const peerBeforeKey = peerKept(beforeKey);
        await gestures.press("Control+Z");
        await context.settle();
        const room = peer.text();
        return {
            localInRoom,
            localUndone:
                localInRoom && shapeBoundsIn(room, OURS)?.y === shapeBoundsIn(beforeEdit, OURS)?.y,
            peerReverted: peerBeforeKey && !peerKept(room),
        };
    }
}
