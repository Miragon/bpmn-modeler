import { holdsElement, nameIn, renameIn } from "../../domain/bpmnTextFacts";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { watchPeerChange } from "./peerChangeWatch";
import { DOCUMENT_WAIT_MS, NOTICE_WAIT_MS } from "./sameElementPeerFirst";
import { waitForOurNotice } from "./sameElementRename";

/** The context pad opens at a selected element; a write of the peer's then meets a settled canvas. */
const SELECTION_SETTLE_MS = 300;
const DELETION_WAIT_MS = 1_000;

/**
 * One sync of ours with two parts, one of which clashes: Delete removes two
 * unconnected elements while the page holds the import of the peer's rename of
 * one of them, as in `same-element-peer-first`. The host refuses the whole
 * sync, tries its parts and drops only the clashing deletion.
 */
export class WideEdit implements Scenario {
    readonly name = "wide-edit";
    readonly freshEditorPerTry = true;

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, observer, gestures, tryIndex } = context;
        const { clashing, deleted, neighbour, primer } = context.wideEdit;
        const names = { clashing: `Peer ${tryIndex}`, neighbour: `Near ${tryIndex}` };
        const primerLabel = `Primer ${tryIndex}`;
        await gestures.selectElements([clashing, deleted]);
        await context.delay(SELECTION_SETTLE_MS);
        const primerWatch = await watchPeerChange(context, {
            elementId: primer,
            label: primerLabel,
        });
        primerWatch.write(() => peer.write(renameIn(peer.text(), primer, primerLabel)));
        if ((await primerWatch.shown()).observation.outcome === "notShown") {
            return { findings: ["the primer change was not shown, so nothing was deleted"] };
        }
        peer.write(
            renameIn(renameIn(peer.text(), clashing, names.clashing), neighbour, names.neighbour),
        );
        const documentHeldPeers = await context.waitFor(
            async () =>
                nameIn((await observer.documentState())?.text ?? "", clashing) === names.clashing,
            DOCUMENT_WAIT_MS,
        );
        const pressedAt = observer.now();
        await gestures.press("Delete");
        const made = await context.waitFor(
            async () => (await observer.drawnLabel(deleted)) === null,
            DELETION_WAIT_MS,
        );
        const told = made && (await waitForOurNotice(context, pressedAt, NOTICE_WAIT_MS));
        return {
            local: { made, landed: (text) => !holdsElement(text, deleted) },
            peer: {
                landed: (text) =>
                    nameIn(text, clashing) === names.clashing &&
                    nameIn(text, neighbour) === names.neighbour,
            },
            findings: [
                ...(documentHeldPeers
                    ? []
                    : ["the peer's renames did not reach VS Code before Delete"]),
                ...(made && documentHeldPeers && !told
                    ? ["the dropped deletion showed no notice"]
                    : []),
            ],
        };
    }
}
