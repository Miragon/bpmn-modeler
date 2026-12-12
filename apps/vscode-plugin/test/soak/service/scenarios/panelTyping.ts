import { renameIn } from "../../domain/bpmnTextFacts";
import {
    classifyPanelCrossing,
    documentOrderAgrees,
    nextPanelWriteDelay,
    PANEL_DEBOUNCE_MS,
} from "../../domain/panelCrossing";
import { aimAfter, INITIAL_AIM, type RaceAim } from "../../domain/raceAim";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { isNamed } from "./fixtureElements";
import { watchPeerChange } from "./peerChangeWatch";
import { waitPrecisely } from "./precisely";

const PANEL_NAME_FIELD_ID = "bio-properties-panel-name";

/**
 * A name typed in the properties panel; the peer's change is aimed to be
 * drawn inside the panel's debounce, while our value waits in the field. The
 * aim follows the time each try measured from our last key to the drawing.
 */
export class PanelTyping implements Scenario {
    readonly name = "panel-typing";
    readonly freshEditorPerTry = false;
    private aim: RaceAim = INITIAL_AIM;

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, observer, tryIndex } = context;
        const { ours, peers } = context.fixture;
        const typed = `Ship parcel ${tryIndex}`;
        const name = `Panel peer ${tryIndex}`;
        const writeDelayMs = Math.round(nextPanelWriteDelay(this.aim, tryIndex));
        await gestures.clickElement(ours);
        await context.delay(400);
        await gestures.focusPanelName();
        await gestures.press("Control+A");
        await context.delay(50);
        const watch = await watchPeerChange(context, {
            elementId: peers,
            label: name,
            panel: { fieldId: PANEL_NAME_FIELD_ID, oursId: ours },
        });
        await gestures.type(typed);
        await waitPrecisely(() => observer.now(), writeDelayMs);
        watch.write(() => peer.write(renameIn(peer.text(), peers, name)));
        const { observation, sighting } = await watch.shown();
        const shownInField =
            sighting?.panelValue === typed || (await observer.panelNameValue()) === typed;
        // The peer's change can redraw the field with the model's value while ours still commits.
        const reachedRoom = await context.waitFor(
            async () => isNamed(ours, typed)(peer.text()),
            PANEL_DEBOUNCE_MS + 1_500,
        );
        await context.settle();
        await gestures.clickEmptyCanvas();
        if (sighting?.paintedAt != null && sighting.lastPanelInputAt != null) {
            this.aim = aimAfter(
                this.aim,
                writeDelayMs,
                sighting.paintedAt - sighting.lastPanelInputAt,
            );
        }
        const crossing = classifyPanelCrossing({ typed, sighting });
        return {
            local: { made: shownInField || reachedRoom, landed: isNamed(ours, typed) },
            peer: { landed: isNamed(peers, name) },
            peerShown: observation,
            panel: ({ changes }) => ({
                crossing,
                valueWhenShown: sighting?.panelValue ?? null,
                findings:
                    crossing === "crossed" &&
                    !documentOrderAgrees(changes, isNamed(ours, typed), isNamed(peers, name))
                        ? ["panel crossing: page and document order disagree"]
                        : [],
            }),
            findings:
                observation.outcome === "notShown"
                    ? ["the peer's change was not drawn while the panel value was pending"]
                    : [],
        };
    }
}
