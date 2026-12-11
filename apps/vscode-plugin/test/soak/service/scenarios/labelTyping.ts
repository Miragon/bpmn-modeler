import { renameIn } from "../../domain/bpmnTextFacts";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { isNamed, labelDrawn, OURS, PEERS } from "./fixtureElements";

const squash = (text: string | null) => (text ?? "").replace(/\s+/g, "");

/** A label typed while the peer's change to another element is drawn; Enter after it. */
export class LabelTyping implements Scenario {
    readonly name = "label-typing";
    readonly freshEditorPerTry = false;

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, observer, tryIndex } = context;
        const typed = `Dispatch ${tryIndex}`;
        const name = `Label peer ${tryIndex}`;
        await gestures.clickElement(OURS);
        await context.delay(300);
        await gestures.doubleClickElement(OURS);
        await gestures.press("Control+A");
        await gestures.type(typed);
        const editor = await observer.labelEditor();
        const made = editor.open && squash(editor.text) === squash(typed);
        peer.write(renameIn(peer.text(), PEERS, name));
        const drawn = await labelDrawn(context, PEERS, name);
        const stillOpen = (await observer.labelEditor()).open;
        await gestures.press("Enter");
        const findings = [
            ...(drawn ? [] : ["the peer's change was not drawn while the label was typed"]),
            ...(made && !stillOpen ? ["the import closed the label editor"] : []),
        ];
        return {
            local: { made, landed: isNamed(OURS, typed) },
            peer: { landed: isNamed(PEERS, name) },
            findings,
        };
    }
}
