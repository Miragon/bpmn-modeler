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

/**
 * design-iq#522 mechanism A: a non-ASCII name whose length changes moves the
 * document's byte size, then our drag and Ctrl+S.
 */
export class Save implements Scenario {
    readonly name = "save";
    readonly freshEditorPerTry = false;

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, tryIndex } = context;
        const name = `Prüfung ${"ä".repeat((tryIndex % 5) + 1)}`;
        peer.write(renameIn(peer.text(), PEERS, name));
        await labelDrawn(context, PEERS, name);
        await context.settle();
        const beforeDrag = peer.text();
        const { made } = await gestures.drag(
            OURS,
            0,
            towardHome(beforeDrag, OURS, "y", OURS_HOME.y, 60),
        );
        await context.settle();
        await gestures.clickEmptyCanvas();
        await gestures.press("Control+S");
        return {
            local: { made, landed: hasMoved(beforeDrag, OURS) },
            peer: { landed: isNamed(PEERS, name) },
        };
    }
}
