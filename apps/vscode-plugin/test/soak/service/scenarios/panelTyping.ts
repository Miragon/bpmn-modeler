import { renameIn } from "../../domain/bpmnTextFacts";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { isNamed, OURS, PEERS } from "./fixtureElements";

/** The peer renames inside the panel input's debounce. */
const PEER_AFTER_LAST_KEY_MS = 100;

/** A name typed in the properties panel; the peer's change arrives before the panel commits it. */
export class PanelTyping implements Scenario {
    readonly name = "panel-typing";
    readonly freshEditorPerTry = false;

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, observer, tryIndex } = context;
        const typed = `Ship parcel ${tryIndex}`;
        const name = `Panel peer ${tryIndex}`;
        await gestures.clickElement(OURS);
        await context.delay(400);
        await gestures.focusPanelName();
        await gestures.press("Control+A");
        await context.delay(50);
        await gestures.type(typed);
        const made = (await observer.panelNameValue()) === typed;
        await context.delay(PEER_AFTER_LAST_KEY_MS);
        peer.write(renameIn(peer.text(), PEERS, name));
        await context.settle();
        await gestures.clickEmptyCanvas();
        return {
            local: { made, landed: isNamed(OURS, typed) },
            peer: { landed: isNamed(PEERS, name) },
        };
    }
}
