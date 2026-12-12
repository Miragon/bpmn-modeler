import { renameIn } from "../../domain/bpmnTextFacts";
import { sameLabel } from "../../domain/sameLabel";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { isNamed } from "./fixtureElements";
import { watchPeerChange } from "./peerChangeWatch";

/** A label typed while the peer's change to another element is drawn; Enter after it. */
export class LabelTyping implements Scenario {
    readonly name = "label-typing";
    readonly freshEditorPerTry = false;

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, observer, tryIndex } = context;
        const { ours, peers } = context.fixture;
        const typed = `Dispatch ${tryIndex}`;
        const name = `Label peer ${tryIndex}`;
        const watch = await watchPeerChange(context, { elementId: peers, label: name });
        await gestures.clickElement(ours);
        await context.delay(300);
        await gestures.doubleClickElement(ours);
        await gestures.press("Control+A");
        await gestures.type(typed);
        const editor = await observer.labelEditor();
        const made = editor.open && sameLabel(editor.text, typed);
        watch.write(() => peer.write(renameIn(peer.text(), peers, name)));
        const shown = await watch.shown();
        const stillOpen = (await observer.labelEditor()).open;
        await gestures.press("Enter");
        const findings = [
            ...(shown.observation.outcome === "notShown"
                ? ["the peer's change was not drawn while the label was typed"]
                : []),
            ...(made && !stillOpen ? ["the import closed the label editor"] : []),
        ];
        return {
            local: { made, landed: isNamed(ours, typed) },
            peer: { landed: isNamed(peers, name) },
            peerShown: shown.observation,
            findings,
        };
    }
}
