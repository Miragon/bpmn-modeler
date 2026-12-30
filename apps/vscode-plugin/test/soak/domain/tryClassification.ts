import { idsIn, isDiagramText, nameIn, shapeIdsIn } from "./bpmnTextFacts";
import type { DragDelta } from "./dragDelta";
import {
    type CrossingMerge,
    crossingMergeOf,
    fullImportReasonOf,
    isEditRefusal,
    isFileModifiedSince,
    isOurRefusedWrite,
    isOurWarning,
    isSaveError,
    type LogLine,
    ourDropOf,
} from "./logLines";
import { judgedNoticeOf, type LostEditTiming, lostEditTiming } from "./lostEditTiming";
import { isOurDroppedEditNotice, kindOfNotice, type NoticeKind } from "./noticeKinds";
import { type NoticeNaming, noticeNamesEdit } from "./noticeNaming";
import type { PanelTiming } from "./panelCrossing";
import type { PeerShownOutcome } from "./peerShown";
import {
    type Crossing,
    crossingOf,
    documentNamesOf,
    drawnWinnerOf,
    oursReachedDocument,
    roomWinnerOf,
    type SameElementAim,
    sameElementVerdict,
    type SameElementVerdict,
    type SameElementWinners,
} from "./sameElement";
import type { ScenarioName } from "./scenarioCatalog";
import type {
    CanvasObservation,
    ChainAfterFollowUp,
    TryObservation,
    UncleanStart,
    UndoAfterPeerObservation,
    UndoObservation,
} from "./tryObservation";

/** `lostLogOnly` and `lostSilently` both reach the user without a notice. */
type LocalOutcome = "kept" | "lostWithNotice" | "lostLogOnly" | "lostSilently" | "notMade" | "none";

type PeerOutcome = "kept" | "reverted" | "none";

type UndoneOutcome = "localUndone" | "peerReverted" | "both";

/**
 * What Ctrl+Z after the peer's change did. `cleared`: undid nothing and told
 * that the outside change reset the undo history. `lost`: undid nothing and
 * told nothing, though our edit was in the room. `localNotInRoom`: our edit
 * never reached the room, so an empty undo says nothing.
 */
export type UndoAfterPeerOutcome = UndoneOutcome | "cleared" | "lost" | "localNotInRoom";

/** `localNotInRoom`: our edit never reached the room, so the key's effect on it cannot be told. */
export type OwnEditUndoOutcome = UndoneOutcome | "nothing" | "localNotInRoom";

/**
 * Whether a try's Ctrl+Z keys were shown to reach the editor. `silent`: a
 * key showed no sign though our edit was in the room. `notJudged`: our edit
 * was not in the room before a key, so it could show none.
 */
export type UndoProof = "arrived" | "silent" | "notJudged";

/** A same-element try judged against criterion 3. */
export interface SameElementJudgement {
    readonly aim: SameElementAim;
    readonly aimDelayMs: number | null;
    readonly aimMissed: string | null;
    readonly crossing: Crossing;
    readonly winners: SameElementWinners;
    /** The element's name in the room, to show a mixed one. */
    readonly roomName: string | null;
    readonly verdict: SameElementVerdict;
    /** How our first dropped-edit notice named the edit; `null` without one. */
    readonly notice: NoticeNaming | null;
}

export interface TryVerdict {
    readonly scenario: ScenarioName;
    readonly tryIndex: number;
    readonly startedAt: number;
    readonly durationMs: number;
    /** Set when the harness failed; such a try is counted apart, never as a pass. */
    readonly harnessError: string | null;
    readonly local: LocalOutcome;
    readonly peer: PeerOutcome;
    /** The VS Code document and the room hold different texts after the settle. */
    readonly diverged: boolean;
    readonly wedged: boolean;
    readonly followUpLost: boolean;
    /** The follow-up drag could not be made, so the try says nothing about a wedge. */
    readonly followUpFailed: boolean;
    readonly blankCanvas: boolean;
    readonly stuckOverlays: readonly string[];
    readonly saveErrors: number;
    readonly fileModifiedSince: number;
    readonly tabLeftDirty: boolean;
    /** What designIQ's save after the follow-up drag left; `null` when the try never got there. */
    readonly afterFollowUp: {
        readonly fileModifiedSince: number;
        readonly leftDirty: boolean;
    } | null;
    readonly uncleanStart: UncleanStart | null;
    readonly refusals: { readonly total: number; readonly ours: number; readonly designIq: number };
    /** Only for the race band: whether designIQ's edit was refused in this try. */
    readonly band: "hit" | "miss" | null;
    readonly offsetMs: number | null;
    readonly fireDelayMs: number | null;
    readonly undo: UndoAfterPeerOutcome | null;
    readonly undoAfterOwnEdit: OwnEditUndoOutcome | null;
    readonly undoProof: UndoProof | null;
    readonly peerShown: PeerShownOutcome | null;
    readonly peerShownMs: number | null;
    /** How far the page's clock could be off for that time, ± ms. */
    readonly peerShownClockUncertaintyMs: number | null;
    readonly panelTiming: PanelTiming | null;
    readonly dragDelta: DragDelta | null;
    readonly notices: readonly { readonly kind: NoticeKind; readonly text: string }[];
    readonly pageErrors: number;
    readonly findings: readonly string[];
    readonly sameElement: SameElementJudgement | null;
    /** What our host logged of its merges of crossing edits. */
    readonly merges: readonly CrossingMerge[];
    /** Why our page imported a text in full instead of patching the canvas, once per import. */
    readonly fullImports: readonly string[];
    /** When the try's dropped edit was shown, for criterion 1; `null` where the try forced no loss. */
    readonly lostEdit: LostEditTiming | null;
}

/** A drop counts as kept only where the whole delta landed; a part of it is not the edit made. */
function keptAsMade({ local, dragDelta }: TryObservation): boolean {
    return (local?.landed ?? false) && (dragDelta === undefined || dragDelta === "asDragged");
}

function localOutcome(observation: TryObservation): LocalOutcome {
    const { local } = observation;
    if (!local) return "none";
    if (!local.made) return "notMade";
    if (keptAsMade(observation) || sameElementReachedDocument(observation)) return "kept";
    if (observation.notices.some(isOurDroppedEditNotice)) return "lostWithNotice";
    return observation.ourLog.some(isOurWarning) ? "lostLogOnly" : "lostSilently";
}

function sameElementNames({ sameElement, documentTimeline }: TryObservation) {
    return sameElement
        ? documentNamesOf(documentTimeline ?? [], sameElement.elementId, sameElement.names)
        : [];
}

/** On the same element, an edit that reached the document is judged by criterion 3, not counted lost. */
function sameElementReachedDocument(observation: TryObservation): boolean {
    return (
        observation.sameElement !== undefined && oursReachedDocument(sameElementNames(observation))
    );
}

function sameElementJudgement(
    observation: TryObservation,
    designIqRefusals: number,
    lostEdit: LostEditTiming | null,
): SameElementJudgement | null {
    const { sameElement } = observation;
    if (!sameElement) return null;
    const { elementId, names } = sameElement;
    const crossing = crossingOf({
        aim: sameElement.aim,
        aimMissed: sameElement.aimMissed,
        made: observation.local?.made ?? false,
        drop: ourDropOf(observation.ourLog)?.drop ?? null,
        ourWriteRefused: observation.ourLog.some(isOurRefusedWrite),
        designIqRefusals,
        documentNames: sameElementNames(observation),
        peerSawOurs: sameElement.peerSawOurs,
        editorOpenAtEnter: sameElement.editorOpenAtEnter,
        peerShownBeforeEnter: sameElement.peerShownBeforeEnter,
    });
    const winners: SameElementWinners = {
        room: roomWinnerOf(observation.roomText, elementId, names),
        document: observation.document
            ? roomWinnerOf(observation.document.text, elementId, names)
            : "missing",
        canvas: drawnWinnerOf(sameElement.drawnLabel, names),
    };
    const noticeText = judgedNoticeOf(lostEdit, observation.notices);
    const notice =
        noticeText === null
            ? null
            : noticeNamesEdit(noticeText, {
                  elementId,
                  nameBefore: names.before,
                  peersName: names.peers,
                  typed: names.ours,
              });
    return {
        aim: sameElement.aim,
        aimDelayMs: sameElement.aimDelayMs,
        aimMissed: sameElement.aimMissed,
        crossing,
        winners,
        roomName: nameIn(observation.roomText, elementId),
        verdict: sameElementVerdict(crossing, winners, notice),
        notice,
    };
}

function lostEditOf(observation: TryObservation): LostEditTiming | null {
    if (!observation.lostEditClocks) return null;
    return lostEditTiming({
        dropAt: ourDropOf(observation.ourLog)?.at ?? null,
        notices: observation.notices,
        clocks: observation.lostEditClocks,
    });
}

/** What the chain shows once it settled: the room, VS Code's document and tab, and our canvas. */
interface ChainState {
    readonly roomText: string;
    readonly document: { readonly text: string; readonly isDirty: boolean } | null;
    readonly tabDirty: boolean;
    readonly canvas: CanvasObservation;
    /** VS Code's renderer log since the previous try's observation, its follow-up drag included. */
    readonly rendererLogSinceTry?: readonly LogLine[];
}

function isBlankCanvas({ roomText, canvas }: ChainState): boolean {
    return (
        isDiagramText(roomText) &&
        shapeIdsIn(roomText).length > 0 &&
        (canvas.shapes === 0 || canvas.containerArea === 0)
    );
}

/**
 * Why a try cannot start from this chain, or `null` when it can: a drawn
 * diagram, its document equal to the room, nothing dirty or stuck.
 */
export function uncleanStartOf(state: ChainState): UncleanStart | null {
    const unclean = (reason: string, leftDirty = false) => ({ reason, leftDirty });
    if (state.document === null) return unclean("no document");
    if (!isDiagramText(state.roomText) || shapeIdsIn(state.roomText).length === 0) {
        return unclean("a room with no diagram");
    }
    if (state.document.text !== state.roomText) return unclean("a document unlike the room");
    const saveFailed = (state.rendererLogSinceTry ?? []).some(isFileModifiedSince)
        ? ", its save failed with File Modified Since"
        : "";
    if (state.document.isDirty) return unclean(`a dirty document${saveFailed}`, true);
    if (state.tabDirty) return unclean(`a dirty tab${saveFailed}`, true);
    if (isBlankCanvas(state)) return unclean("a blank canvas");
    if (state.canvas.overlays.length > 0) return unclean("a stuck overlay");
    return null;
}

function undone(undo: UndoObservation): UndoneOutcome | null {
    if (undo.localUndone && undo.peerReverted) return "both";
    if (undo.peerReverted) return "peerReverted";
    return undo.localUndone ? "localUndone" : null;
}

function undoAfterPeerOutcome(
    undo: UndoAfterPeerObservation | undefined,
): UndoAfterPeerOutcome | null {
    if (!undo) return null;
    if (undo.resetHintShown) return undone(undo) ?? "cleared";
    return undone(undo) ?? (undo.localInRoom ? "lost" : "localNotInRoom");
}

function ownEditUndoOutcome(undo: UndoObservation | undefined): OwnEditUndoOutcome | null {
    if (!undo) return null;
    return undone(undo) ?? (undo.localInRoom ? "nothing" : "localNotInRoom");
}

function undoVerdict(
    observation: TryObservation,
): Pick<TryVerdict, "undo" | "undoAfterOwnEdit" | "undoProof"> {
    const undo = undoAfterPeerOutcome(observation.undo);
    const undoAfterOwnEdit = ownEditUndoOutcome(observation.undoAfterOwnEdit);
    return { undo, undoAfterOwnEdit, undoProof: undoProof(undo, undoAfterOwnEdit) };
}

const FIRST_KEY_PROOF: Record<UndoAfterPeerOutcome, UndoProof> = {
    localUndone: "arrived",
    peerReverted: "arrived",
    both: "arrived",
    cleared: "arrived",
    lost: "silent",
    localNotInRoom: "notJudged",
};

const SECOND_KEY_PROOF: Record<OwnEditUndoOutcome, UndoProof> = {
    localUndone: "arrived",
    peerReverted: "arrived",
    both: "arrived",
    nothing: "silent",
    localNotInRoom: "notJudged",
};

/** A try shows that Ctrl+Z did not revert the peer only when each of its keys is shown to have arrived. */
function undoProof(
    first: UndoAfterPeerOutcome | null,
    second: OwnEditUndoOutcome | null,
): UndoProof | null {
    if (first === null && second === null) return null;
    const proofs = [
        first === null ? "notJudged" : FIRST_KEY_PROOF[first],
        second === null ? "notJudged" : SECOND_KEY_PROOF[second],
    ];
    if (proofs.includes("silent")) return "silent";
    return proofs.every((proof) => proof === "arrived") ? "arrived" : "notJudged";
}

const count = <T>(items: readonly T[], predicate: (item: T) => boolean) =>
    items.filter(predicate).length;

function afterFollowUpVerdict(after: ChainAfterFollowUp | undefined): TryVerdict["afterFollowUp"] {
    if (!after) return null;
    return {
        fileModifiedSince: count(after.rendererLog, isFileModifiedSince),
        leftDirty: after.tabDirty || after.documentDirty,
    };
}

function fullImportsOf({
    ourLog,
    roomText,
    document,
    documentTimeline = [],
}: TryObservation): string[] {
    // An element the try deleted is only in an earlier text.
    const texts = [roomText, document?.text ?? "", ...documentTimeline.map(({ text }) => text)];
    const ids = new Set(texts.flatMap(idsIn));
    return ourLog.map((line) => fullImportReasonOf(line, ids)).filter((reason) => reason !== null);
}

export function classifyTry(observation: TryObservation): TryVerdict {
    const roomIsDiagram = isDiagramText(observation.roomText);
    const overlays = observation.canvas.overlays;
    const notices = observation.notices.map(({ text }) => ({ kind: kindOfNotice(text), text }));
    const refusalsTotal = count(observation.rendererLog, isEditRefusal);
    const refusalsOurs = count(observation.ourLog, isOurRefusedWrite);
    const designIqRefusals = Math.max(0, refusalsTotal - refusalsOurs);
    const base = {
        scenario: observation.scenario,
        tryIndex: observation.tryIndex,
        startedAt: observation.startedAt,
        durationMs: observation.endedAt - observation.startedAt,
        offsetMs: observation.race?.offsetMs ?? null,
        fireDelayMs: observation.race?.fireDelayMs ?? null,
        peerShown: observation.peerShown?.outcome ?? null,
        peerShownMs: observation.peerShown?.shownMs ?? null,
        peerShownClockUncertaintyMs: observation.peerShown?.clockUncertaintyMs ?? null,
        panelTiming: observation.panelTiming ?? null,
        dragDelta: observation.dragDelta ?? null,
        uncleanStart: observation.uncleanStart ?? null,
        notices,
        pageErrors: observation.pageErrors.length,
        findings: observation.findings ?? [],
    };
    if (observation.harnessError !== undefined) {
        return {
            ...base,
            harnessError: observation.harnessError,
            local: "none",
            peer: "none",
            diverged: false,
            wedged: false,
            followUpLost: false,
            followUpFailed: false,
            blankCanvas: false,
            stuckOverlays: [],
            saveErrors: 0,
            fileModifiedSince: 0,
            tabLeftDirty: false,
            afterFollowUp: null,
            refusals: { total: 0, ours: 0, designIq: 0 },
            band: null,
            undo: null,
            undoAfterOwnEdit: null,
            undoProof: null,
            sameElement: null,
            merges: [],
            fullImports: [],
            lostEdit: null,
        };
    }
    const lostEdit = lostEditOf(observation);
    const fileModifiedSinceLogged = count(observation.rendererLog, isFileModifiedSince);
    const fileModifiedSinceShown = count(notices, ({ kind }) => kind === "fileModifiedSince");
    return {
        ...base,
        harnessError: null,
        local: localOutcome(observation),
        peer: observation.peer ? (observation.peer.landed ? "kept" : "reverted") : "none",
        diverged:
            observation.document !== null && observation.document.text !== observation.roomText,
        wedged:
            observation.followUp === "noEffect" &&
            roomIsDiagram &&
            !overlays.includes("readOnlyBanner"),
        followUpLost: observation.followUp === "lost",
        followUpFailed: observation.followUp === "probeFailed",
        blankCanvas: isBlankCanvas(observation),
        // While the room holds no diagram the read-only banner is what it should show.
        stuckOverlays: overlays.filter((marker) => roomIsDiagram || marker !== "readOnlyBanner"),
        saveErrors: count(observation.rendererLog, isSaveError),
        // VS Code shows at most three toasts and drops a burst, so the log counts too.
        fileModifiedSince: Math.max(fileModifiedSinceLogged, fileModifiedSinceShown),
        tabLeftDirty: observation.tabDirty || (observation.document?.isDirty ?? false),
        afterFollowUp: afterFollowUpVerdict(observation.afterFollowUp),
        refusals: { total: refusalsTotal, ours: refusalsOurs, designIq: designIqRefusals },
        band: observation.race ? (designIqRefusals > 0 ? "hit" : "miss") : null,
        ...undoVerdict(observation),
        sameElement: sameElementJudgement(observation, designIqRefusals, lostEdit),
        merges: observation.ourLog.map(crossingMergeOf).filter((merge) => merge !== null),
        fullImports: fullImportsOf(observation),
        lostEdit,
    };
}

/** A try worth a screenshot: anything but a clean pass. An unclean start is the previous try's. */
export function isNotable(verdict: TryVerdict): boolean {
    return (
        verdict.harnessError !== null ||
        !["kept", "none"].includes(verdict.local) ||
        verdict.peer === "reverted" ||
        verdict.diverged ||
        verdict.wedged ||
        verdict.followUpFailed ||
        verdict.blankCanvas ||
        verdict.stuckOverlays.length > 0 ||
        verdict.fileModifiedSince > 0 ||
        verdict.tabLeftDirty ||
        (verdict.afterFollowUp !== null &&
            (verdict.afterFollowUp.fileModifiedSince > 0 || verdict.afterFollowUp.leftDirty)) ||
        verdict.band === "hit" ||
        verdict.peerShown === "notShown" ||
        (verdict.dragDelta !== null && verdict.dragDelta !== "asDragged") ||
        (verdict.undoProof !== null && verdict.undoProof !== "arrived") ||
        (verdict.sameElement !== null &&
            !["peerWonAndTold", "notACrossing"].includes(verdict.sameElement.verdict)) ||
        (verdict.lostEdit !== null &&
            ["noNotice", "clockUnusable"].includes(verdict.lostEdit.outcome)) ||
        verdict.findings.length > 0
    );
}
