import { renameIn } from "../../domain/bpmnTextFacts";
import type { UndoObservation } from "../../domain/tryObservation";
import { isOutsideChangeResetHint, undoEffect } from "../../domain/undoKeyEffect";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { END_EVENT, hasMoved, isNamed, labelDrawn, OURS, PEERS } from "./fixtureElements";

/**
 * Our drag, then the peer's change on top of it, then Ctrl+Z: what does it take
 * back, and does the editor tell that the outside change reset its undo history?
 * Then a drag of ours on top and Ctrl+Z again: undoing it shows a key reaches
 * the editor after an own edit.
 */
export class UndoAfterPeer implements Scenario {
    readonly name = "undo-after-peer";
    // A new editor and `files.restoreUndoStack: false` start every try with an empty undo stack.
    readonly freshEditorPerTry = true;

    /** `hintWaitMs`: how long the first key's reset hint may take to show; it stays for 5 s. */
    constructor(private readonly options: { readonly hintWaitMs?: number } = {}) {}

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, tryIndex } = context;
        const start = peer.text();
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
        await gestures.press("Control+Z");
        const resetHintShown = await context.waitFor(
            async () => isOutsideChangeResetHint(await context.observer.undoHistoryHint()),
            this.options.hintWaitMs ?? 2_000,
        );
        await context.settle();
        return {
            local: { made, landed: () => reached },
            peer: { landed: peerKept },
            undo: {
                ...undoEffect(
                    { beforeOwnEdit: start, beforeKey, afterKey: peer.text() },
                    END_EVENT,
                    peerKept,
                ),
                resetHintShown,
            },
            undoAfterOwnEdit: await this.undoOwnEdit(context, peerKept),
            findings: peerKept(beforeKey)
                ? []
                : ["the peer's change was not in the room before Ctrl+Z"],
        };
    }

    private async undoOwnEdit(
        context: TryContext,
        peerKept: (text: string) => boolean,
    ): Promise<UndoObservation> {
        const { peer, gestures } = context;
        const beforeOwnEdit = peer.text();
        await gestures.drag(OURS, 0, 40);
        await context.waitFor(async () => hasMoved(beforeOwnEdit, OURS)(peer.text()), 3_000);
        await context.settle();
        await gestures.clickEmptyCanvas();
        const beforeKey = peer.text();
        await gestures.press("Control+Z");
        await context.settle();
        return undoEffect({ beforeOwnEdit, beforeKey, afterKey: peer.text() }, OURS, peerKept);
    }
}
