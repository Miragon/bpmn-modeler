import { nameIn, renameIn } from "../../domain/bpmnTextFacts";
import {
    type BoundaryAim,
    boundaryAimAfter,
    INITIAL_BOUNDARY_AIM,
    landingClassOf,
} from "../../domain/boundaryAim";
import { isEditRefusal } from "../../domain/logLines";
import type { LostEditClocks } from "../../domain/lostEditTiming";
import { documentNamesOf, type SameElementAim } from "../../domain/sameElement";
import type { SameElementObservation } from "../../domain/tryObservation";
import type { Scenario, TryContext, TryOutcome } from "../Scenario";
import { isNamed } from "./fixtureElements";
import { watchPeerChange } from "./peerChangeWatch";
import { waitPrecisely } from "./precisely";
import {
    lostEditClockOffsets,
    paintedBefore,
    pressEnter,
    type SameElementRename,
    sameElementRenameOf,
    typeInLabelEditor,
} from "./sameElementRename";

/** How long our rename may take from Enter to VS Code's document. */
const OURS_IN_DOCUMENT_WAIT_MS = 2_000;
/** designIQ's binding pushes the document's change to the room within this, before the peer resumes. */
const DESIGNIQ_PUSH_MS = 100;
/** The band reads VS Code's refusals since a little before the earliest fire. */
const REFUSAL_LOOKBACK_MS = 2_000;

type Typed = Pick<LostEditClocks, "workbench" | "hostWall"> & { readonly made: boolean };

/**
 * Criterion 3's ours-first order. Even tries hold the peer's connection (a
 * peer with latency): it renames our element blind while our rename reaches
 * VS Code and the room. Odd tries fire the peer's rename at a delay from our
 * Enter that a staircase moves toward VS Code's refusal band. A try that
 * turns into peer first gets its notice 1 s after the drop's log line,
 * inside the runner's settle, which waits for 1.5 s without a log line.
 */
export class SameElementOursFirst implements Scenario {
    readonly name = "same-element-ours-first";
    readonly freshEditorPerTry = false;
    private aim: BoundaryAim = INITIAL_BOUNDARY_AIM;

    act(context: TryContext): Promise<TryOutcome> {
        return context.tryIndex % 2 === 0 ? this.roomCrossing(context) : this.vsCodeBand(context);
    }

    private async roomCrossing(context: TryContext): Promise<TryOutcome> {
        const { peer, peerLink, observer } = context;
        const rename = sameElementRenameOf(context);
        const { elementId, names } = rename;
        const typed = await typeAndTime(context, rename);
        if (!typed.made) return notMade(context, rename, "roomCrossing");
        let peerBase = "";
        let editorOpenAtEnter = false;
        let gesture: LostEditClocks["gesture"];
        peerLink.hold();
        try {
            peerBase = peer.text();
            peer.write(renameIn(peerBase, elementId, names.peers));
            editorOpenAtEnter = (await observer.labelEditor()).open;
            gesture = await pressEnter(context);
            await context.waitFor(
                async () =>
                    nameIn((await observer.documentState())?.text ?? "", elementId) === names.ours,
                OURS_IN_DOCUMENT_WAIT_MS,
            );
            await context.delay(DESIGNIQ_PUSH_MS);
        } finally {
            peerLink.resume();
        }
        return {
            local: { made: true, landed: isNamed(elementId, names.ours) },
            sameElement: () => ({
                ...aimed(rename, "roomCrossing", null),
                peerSawOurs: nameIn(peerBase, elementId) === names.ours,
                editorOpenAtEnter,
                // Held, the peer's change cannot reach our page before Enter.
                peerShownBeforeEnter: false,
            }),
            lostEditClocks: { gesture, workbench: typed.workbench, hostWall: typed.hostWall },
        };
    }

    private async vsCodeBand(context: TryContext): Promise<TryOutcome> {
        const { peer, gestures, observer } = context;
        const rename = sameElementRenameOf(context);
        const { elementId, names } = rename;
        const delayMs = this.aim.delayMs;
        const peersWatch = await watchPeerChange(context, { elementId, label: names.peers });
        const typed = await typeAndTime(context, rename);
        if (!typed.made) return notMade(context, rename, "vsCodeBand", delayMs);
        const editorOpenAtEnter = (await observer.labelEditor()).open;
        let peerBase = "";
        // From the room as the peer holds it when it fires, so a late fire sees our name.
        const firePeer = () =>
            peersWatch.write(() => {
                peerBase = peer.text();
                return peer.write(renameIn(peerBase, elementId, names.peers));
            });
        let gesture: LostEditClocks["gesture"];
        if (delayMs < 0) {
            firePeer();
            await waitPrecisely(() => observer.now(), -delayMs);
            gesture = await pressEnter(context);
        } else {
            const startedAt = observer.now();
            const pressing = gestures.press("Enter");
            await waitPrecisely(() => observer.now(), delayMs);
            firePeer();
            await pressing;
            gesture = { startedAt, endedAt: observer.now() };
        }
        await context.settle();
        const refusals = (
            await observer.rendererLog(gesture.startedAt - REFUSAL_LOOKBACK_MS, observer.now())
        ).filter(isEditRefusal).length;
        const peersShown = await peersWatch.shown(0);
        return {
            local: { made: true, landed: isNamed(elementId, names.ours) },
            sameElement: ({ changes }) => {
                const documentNames = documentNamesOf(changes, elementId, names);
                this.aim = boundaryAimAfter(this.aim, landingClassOf({ refusals, documentNames }));
                return {
                    ...aimed(rename, "vsCodeBand", delayMs),
                    peerSawOurs: nameIn(peerBase, elementId) === names.ours,
                    editorOpenAtEnter,
                    peerShownBeforeEnter: paintedBefore(peersShown.observation, gesture.startedAt),
                };
            },
            lostEditClocks: { gesture, workbench: typed.workbench, hostWall: typed.hostWall },
        };
    }
}

async function typeAndTime(context: TryContext, rename: SameElementRename): Promise<Typed> {
    const clocks = await lostEditClockOffsets(context);
    return { ...clocks, made: await typeInLabelEditor(context, rename) };
}

function aimed(
    { elementId, names }: SameElementRename,
    aim: SameElementAim,
    aimDelayMs: number | null,
) {
    return { elementId, names, aim, aimDelayMs, aimMissed: null };
}

/** Escape drops whatever the editor holds, so the follow-up drag cannot commit it. */
async function notMade(
    context: TryContext,
    rename: SameElementRename,
    aim: SameElementAim,
    aimDelayMs: number | null = null,
): Promise<TryOutcome> {
    await context.gestures.press("Escape");
    const observation: Omit<SameElementObservation, "drawnLabel"> = {
        ...aimed(rename, aim, aimDelayMs),
        peerSawOurs: false,
        editorOpenAtEnter: false,
        peerShownBeforeEnter: null,
    };
    return {
        local: { made: false, landed: isNamed(rename.elementId, rename.names.ours) },
        sameElement: () => observation,
    };
}
