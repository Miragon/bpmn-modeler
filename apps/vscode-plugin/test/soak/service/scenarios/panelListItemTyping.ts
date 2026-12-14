import {
    holdsElement,
    inputParameterNameIn,
    renameIn,
    withInputParameter,
} from "../../domain/bpmnTextFacts";
import { PANEL_DEBOUNCE_MS } from "../../domain/panelCrossing";
import {
    expectedListItemValues,
    inputParameterNameField,
    LIST_ITEM_PEER_WRITE_DELAY_MS,
    listItemTypingFindings,
} from "../../domain/panelListItem";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { isNamed } from "./fixtureElements";
import { watchPeerChange } from "./peerChangeWatch";
import { waitPrecisely } from "./precisely";

const COMMIT_WAIT_MS = PANEL_DEBOUNCE_MS + 1_500;
const SETUP_WAIT_MS = 10_000;

/**
 * Types into an input parameter's name field, inside its list item, while the
 * peer renames another element: the field must stay shown and focused so the
 * later keys reach it, and a Backspace after a second peer's change must edit
 * the field, not delete the task on the canvas.
 */
export class PanelListItemTyping implements Scenario {
    readonly name = "panel-list-item-typing";
    readonly freshEditorPerTry = false;

    /** `commitWaitMs`: how long a typed value may take to reach the room. */
    constructor(private readonly options: { readonly commitWaitMs?: number } = {}) {}

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, observer, tryIndex } = context;
        const { ours, peers } = context.fixture;
        const commitWaitMs = this.options.commitWaitMs ?? COMMIT_WAIT_MS;
        const field = inputParameterNameField(ours);
        const values = expectedListItemValues(tryIndex);
        const valueInRoom = () => inputParameterNameIn(peer.text(), ours);
        // Read after the settle: a commit later than the wait is slow, not lost.
        const settledRoomValue = async (value: string) => {
            await context.waitFor(async () => valueInRoom() === value, commitWaitMs);
            await context.settle();
            return valueInRoom();
        };
        await giveOursAnInputParameter(context);

        await gestures.clickElement(ours);
        await context.delay(400);
        await gestures.focusPanelListItemField(field);
        await gestures.press("Control+A");
        await context.delay(50);
        const name = `List peer ${tryIndex}`;
        const watch = await watchPeerChange(context, { elementId: peers, label: name });
        await gestures.type(values.first);
        const firstTypedAt = observer.now();
        const typed = await observer.panelListItemField(field);
        await waitPrecisely(
            () => observer.now(),
            firstTypedAt + LIST_ITEM_PEER_WRITE_DELAY_MS - observer.now(),
        );
        watch.write(() => peer.write(renameIn(peer.text(), peers, name)));
        const shown = await watch.shown();
        const firstKeysInRoom = await settledRoomValue(values.first);
        const afterPeer = await observer.panelListItemField(field);

        const secondName = `List peer ${tryIndex} again`;
        const secondWatch = await watchPeerChange(context, {
            elementId: peers,
            label: secondName,
        });
        await gestures.type(values.laterKeys);
        await waitPrecisely(() => observer.now(), LIST_ITEM_PEER_WRITE_DELAY_MS);
        secondWatch.write(() => peer.write(renameIn(peer.text(), peers, secondName)));
        const secondShown = await secondWatch.shown();
        const laterKeysInRoom = await settledRoomValue(values.later);
        const afterSecondPeer = await observer.panelListItemField(field);

        await gestures.press("Backspace");
        await context.waitFor(
            async () => !holdsElement(peer.text(), ours) || valueInRoom() === values.afterBackspace,
            commitWaitMs,
        );
        await context.settle();
        const afterBackspace = {
            taskInRoom: holdsElement(peer.text(), ours),
            valueInRoom: valueInRoom(),
        };
        await gestures.clickEmptyCanvas();

        const made = typed.focus === "field" && typed.fieldValue === values.first;
        return {
            local: {
                made,
                landed: (roomText) =>
                    inputParameterNameIn(roomText, ours) === values.afterBackspace,
            },
            peer: { landed: isNamed(peers, secondName) },
            peerShown: shown.observation,
            findings: [
                ...(
                    [
                        [shown, "the peer's change"],
                        [secondShown, "the second peer's change"],
                    ] as const
                ).flatMap(([{ observation }, change]) =>
                    observation.outcome === "notShown"
                        ? [`${change} was not drawn while the list item field was typed`]
                        : [],
                ),
                ...listItemTypingFindings({
                    values,
                    made,
                    firstKeysInRoom,
                    afterPeer,
                    laterKeysInRoom,
                    afterSecondPeer,
                    afterBackspace,
                }),
            ],
        };
    }
}

/**
 * Through the peer, so the other scenarios keep their fixture as it is. A
 * Backspace that reached the canvas in an earlier try deleted our task: then
 * the fixture comes back with it.
 */
async function giveOursAnInputParameter(context: TryContext): Promise<void> {
    const { peer, observer } = context;
    const { ours } = context.fixture;
    const room = peer.text();
    if (inputParameterNameIn(room, ours) !== null) return;
    const base = holdsElement(room, ours) ? room : context.fixtureText;
    peer.write(withInputParameter(base, ours, "carrier", "DHL"));
    const arrived = await context.waitFor(
        async () => (await observer.documentState())?.text === peer.text(),
        SETUP_WAIT_MS,
    );
    if (!arrived) throw new Error("our document never took the input parameter the peer added");
    await context.settle();
}
