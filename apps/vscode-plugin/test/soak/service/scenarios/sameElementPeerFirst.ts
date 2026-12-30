import { nameIn, renameIn } from "../../domain/bpmnTextFacts";
import type { SameElementObservation } from "../../domain/tryObservation";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { isNamed } from "./fixtureElements";
import { watchPeerChange } from "./peerChangeWatch";
import {
    lostEditClockOffsets,
    paintedBefore,
    pressEnter,
    type SameElementRename,
    sameElementRenameOf,
    typeInLabelEditor,
    waitForOurNotice,
} from "./sameElementRename";

/** The label participant reopens the editor last in an import. */
const EDITOR_REOPEN_WAIT_MS = 300;
/** Long past the import, so an editor still closed then lost our typed name. */
const EDITOR_LATE_REOPEN_WAIT_MS = 1_000;
/** Well inside the page's import throttle (IMPORT_THROTTLE_MIN_MS, 300 ms) after the primer's import. */
export const DOCUMENT_WAIT_MS = 200;
/** The core shows a drop's notice NOTICE_DELAY_MS (1 s) after it, plus render time. */
export const NOTICE_WAIT_MS = 5_000;

/**
 * Criterion 1's forced loss and criterion 3's peer-first order. A primer
 * change of another element opens the page's import throttle; the peer's
 * rename of our element lands in VS Code while the page holds its import,
 * and Enter sends our rename made against the older revision. Both changed
 * the same line, so the host refuses to merge it and drops it.
 */
export class SameElementPeerFirst implements Scenario {
    readonly name = "same-element-peer-first";
    readonly freshEditorPerTry = false;

    async act(context: TryContext): Promise<TryOutcome> {
        const { peer, observer, tryIndex } = context;
        const rename = sameElementRenameOf(context);
        const { elementId, names } = rename;
        const primer = { elementId: context.fixture.peers, label: `Primer ${tryIndex}` };
        const clocks = await lostEditClockOffsets(context);
        const primerWatch = await watchPeerChange(context, primer);
        const made = await typeInLabelEditor(context, rename);
        if (!made) return missed(context, rename, made, "editorNotOpened");
        primerWatch.write(() => peer.write(renameIn(peer.text(), primer.elementId, primer.label)));
        if ((await primerWatch.shown()).observation.outcome === "notShown") {
            return missed(context, rename, made, "primerNotShown");
        }
        const reopened = await context.waitFor(
            async () => (await observer.labelEditor()).open,
            EDITOR_REOPEN_WAIT_MS,
        );
        if (!reopened) return notReopened(context, rename);
        const peersWatch = await watchPeerChange(context, { elementId, label: names.peers });
        const peerBase = peer.text();
        peersWatch.write(() => peer.write(renameIn(peerBase, elementId, names.peers)));
        const documentHeldPeers = await context.waitFor(
            async () =>
                nameIn((await observer.documentState())?.text ?? "", elementId) === names.peers,
            DOCUMENT_WAIT_MS,
        );
        const editorOpenAtEnter = (await observer.labelEditor()).open;
        const gesture = await pressEnter(context);
        const peersShown = await peersWatch.shown();
        await waitForOurNotice(context, gesture.startedAt, NOTICE_WAIT_MS);
        return {
            local: { made, landed: isNamed(elementId, names.ours) },
            sameElement: () => ({
                ...aimed(rename),
                aimMissed: null,
                peerSawOurs: nameIn(peerBase, elementId) === names.ours,
                editorOpenAtEnter,
                peerShownBeforeEnter: paintedBefore(peersShown.observation, gesture.startedAt),
            }),
            lostEditClocks: { gesture, ...clocks },
            findings: documentHeldPeers
                ? []
                : ["the peer's rename did not reach VS Code before Enter"],
        };
    }
}

function aimed({ elementId, names }: SameElementRename) {
    return { elementId, names, aim: "throttleHeld", aimDelayMs: null } as const;
}

/**
 * The import closed the editor while it held our typed name. The label
 * participant must reopen it with that name, so one that stays closed lost it:
 * the edit counts as made, and criterion 1 judges what became of it.
 */
async function notReopened(context: TryContext, rename: SameElementRename): Promise<TryOutcome> {
    const reopenedLate = await context.waitFor(
        async () => (await context.observer.labelEditor()).open,
        EDITOR_LATE_REOPEN_WAIT_MS,
    );
    if (reopenedLate) return missed(context, rename, true, "editorReopenedLate");
    const observation: Omit<SameElementObservation, "drawnLabel"> = {
        ...aimed(rename),
        aimMissed: "editorNotReopened",
        peerSawOurs: false,
        editorOpenAtEnter: false,
        peerShownBeforeEnter: null,
    };
    return {
        local: { made: true, landed: isNamed(rename.elementId, rename.names.ours) },
        sameElement: () => observation,
        findings: [
            "the label editor the primer's import closed did not reopen with our typed name",
        ],
    };
}

/**
 * Escape drops the typed name, so it does not land with the follow-up drag.
 * A missed aim judges no edit, so criterion 1 does not count the drop.
 */
async function missed(
    context: TryContext,
    rename: SameElementRename,
    made: boolean,
    aimMissed: string,
): Promise<TryOutcome> {
    await context.gestures.press("Escape");
    const observation: Omit<SameElementObservation, "drawnLabel"> = {
        ...aimed(rename),
        aimMissed,
        peerSawOurs: false,
        editorOpenAtEnter: false,
        peerShownBeforeEnter: null,
    };
    return {
        ...(made ? {} : { local: { made, landed: isNamed(rename.elementId, rename.names.ours) } }),
        sameElement: () => observation,
    };
}
