import { renameIn } from "../../domain/bpmnTextFacts";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { hasMoved, homeOf, isNamed, towardHome } from "./fixtureElements";
import { watchPeerChange } from "./peerChangeWatch";

/** The peer's change, drawn and settled; then our drag and Ctrl+S. */
async function peerChangeThenDragAndSave(
    context: TryContext,
    change: { readonly elementId: string; readonly name: string; readonly text: () => string },
): Promise<TryOutcome> {
    const { peer, gestures } = context;
    const { ours } = context.fixture;
    const watch = await watchPeerChange(context, {
        elementId: change.elementId,
        label: change.name,
    });
    watch.write(() => peer.write(change.text()));
    const shown = await watch.shown();
    await context.settle();
    const beforeDrag = peer.text();
    const { made } = await gestures.drag(
        ours,
        0,
        towardHome(beforeDrag, ours, "y", homeOf(context, ours).y, 60),
    );
    await context.settle();
    await gestures.clickEmptyCanvas();
    await gestures.press("Control+S");
    return {
        local: { made, landed: hasMoved(beforeDrag, ours) },
        peer: { landed: isNamed(change.elementId, change.name) },
        peerShown: shown.observation,
    };
}

/** The peer renames with a non-ASCII name whose length changes the document's byte size; then our drag and Ctrl+S. */
export class Save implements Scenario {
    readonly name = "save";
    readonly freshEditorPerTry = false;

    act(context: TryContext): Promise<TryOutcome> {
        const { peers } = context.fixture;
        const name = `Prüfung ${"ä".repeat((context.tryIndex % 5) + 1)}`;
        return peerChangeThenDragAndSave(context, {
            elementId: peers,
            name,
            text: () => renameIn(context.peer.text(), peers, name),
        });
    }
}
