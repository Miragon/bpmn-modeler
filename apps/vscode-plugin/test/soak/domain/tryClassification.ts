import { isDiagramText, shapeIdsIn } from "./bpmnTextFacts";
import {
    isEditRefusal,
    isFileModifiedSince,
    isOurRefusedWrite,
    isOurWarning,
    isSaveError,
} from "./logLines";
import { kindOfNotice, type NoticeKind } from "./noticeKinds";
import type { ScenarioName } from "./scenarioCatalog";
import type { TryObservation, UndoObservation } from "./tryObservation";

/** An open dropped-edit notice covers later drops of its editor for this long. */
const NOTICE_COVERS_MS = 30_000;

/** The markers a canvas must not keep once no input is under way. */
export const OVERLAY_MARKERS = [
    "dragGroup",
    "dragging",
    "cursor",
    "directEditing",
    "busySurface",
    "readOnlyBanner",
] as const;

export type LocalOutcome =
    | "kept"
    | "lostWithNewNotice"
    | "lostCoveredByOpenNotice"
    | "lostLogOnly"
    | "lostSilently"
    | "notMade"
    | "none";

export type PeerOutcome = "kept" | "reverted" | "none";

export type UndoOutcome = "localUndone" | "peerReverted" | "both" | "nothing";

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
    readonly blankCanvas: boolean;
    readonly stuckOverlays: readonly string[];
    readonly saveErrors: number;
    readonly fileModifiedSince: number;
    readonly tabLeftDirty: boolean;
    readonly refusals: { readonly total: number; readonly ours: number; readonly designIq: number };
    /** Only for the race band: whether designIQ's edit was refused in this try. */
    readonly band: "hit" | "miss" | null;
    readonly offsetMs: number | null;
    readonly fireDelayMs: number | null;
    readonly undo: UndoOutcome | null;
    readonly notices: readonly { readonly kind: NoticeKind; readonly text: string }[];
    readonly pageErrors: number;
    readonly findings: readonly string[];
}

function localOutcome(observation: TryObservation): LocalOutcome {
    const { local } = observation;
    if (!local) return "none";
    if (!local.made) return "notMade";
    if (local.landed) return "kept";
    if (observation.notices.some(({ text }) => kindOfNotice(text) === "ourDroppedEdit")) {
        return "lostWithNewNotice";
    }
    const logged = observation.ourLog.some(isOurWarning);
    const { ourNoticeShownBefore, startedAt } = observation;
    if (
        logged &&
        ourNoticeShownBefore !== null &&
        startedAt - ourNoticeShownBefore < NOTICE_COVERS_MS
    ) {
        return "lostCoveredByOpenNotice";
    }
    return logged ? "lostLogOnly" : "lostSilently";
}

function undoOutcome(undo: UndoObservation | undefined): UndoOutcome | null {
    if (!undo) return null;
    if (undo.localUndone && undo.peerReverted) return "both";
    if (undo.peerReverted) return "peerReverted";
    return undo.localUndone ? "localUndone" : "nothing";
}

const count = <T>(items: readonly T[], predicate: (item: T) => boolean) =>
    items.filter(predicate).length;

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
            blankCanvas: false,
            stuckOverlays: [],
            saveErrors: 0,
            fileModifiedSince: 0,
            tabLeftDirty: false,
            refusals: { total: 0, ours: 0, designIq: 0 },
            band: null,
            undo: null,
        };
    }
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
        blankCanvas:
            roomIsDiagram &&
            shapeIdsIn(observation.roomText).length > 0 &&
            (observation.canvas.shapes === 0 || observation.canvas.containerArea === 0),
        // While the room holds no diagram the read-only banner is what it should show.
        stuckOverlays: overlays.filter((marker) => roomIsDiagram || marker !== "readOnlyBanner"),
        saveErrors: count(observation.rendererLog, isSaveError),
        // VS Code shows at most three toasts and drops a burst, so the log counts too.
        fileModifiedSince: Math.max(fileModifiedSinceLogged, fileModifiedSinceShown),
        tabLeftDirty: observation.tabDirty || (observation.document?.isDirty ?? false),
        refusals: { total: refusalsTotal, ours: refusalsOurs, designIq: designIqRefusals },
        band: observation.race ? (designIqRefusals > 0 ? "hit" : "miss") : null,
        undo: undoOutcome(observation.undo),
    };
}
