import type { DragDelta } from "./dragDelta";
import type { LogLine } from "./logLines";
import type { LostEditClocks } from "./lostEditTiming";
import type { PanelTiming } from "./panelCrossing";
import type { PeerShownObservation } from "./peerShown";
import type { SameElementAim, SameElementNames } from "./sameElement";
import type { ScenarioName } from "./scenarioCatalog";

/** Something the workbench showed: a toast or a dialog, with when it appeared. */
export interface SeenNotice {
    readonly at: number;
    readonly text: string;
}

/** The local edit a try made, as far as the canvas and the room tell. */
interface LocalEditObservation {
    /** The gesture took effect on the canvas before it ended, such as a drag preview or an open label editor. */
    readonly made: boolean;
    /** Its change is in the room's text after the settle. */
    readonly landed: boolean;
}

/** The markers a canvas must not keep once no input is under way. */
export type OverlayMarker =
    "dragGroup" | "dragging" | "cursor" | "directEditing" | "busySurface" | "readOnlyBanner";

/** What the canvas showed after the settle, with no input under way. */
export interface CanvasObservation {
    readonly shapes: number;
    readonly containerArea: number;
    readonly overlays: readonly OverlayMarker[];
}

/**
 * One more drag after the try: did the editor still write it? `probeFailed`:
 * the drag could not be made, as on a blank canvas or a covered element.
 */
export type FollowUpResult = "landed" | "lost" | "noEffect" | "notProbed" | "probeFailed";

/** What Ctrl+Z took back of what the room held just before the key. */
export interface UndoObservation {
    /** Our edit was in the room just before the key; without it `localUndone` says nothing. */
    readonly localInRoom: boolean;
    readonly localUndone: boolean;
    readonly peerReverted: boolean;
}

/** Ctrl+Z after the peer's change, which clears the editor's own undo stack. */
export interface UndoAfterPeerObservation extends UndoObservation {
    /** The editor told that an outside change reset its undo history: the key reached it. */
    readonly resetHintShown: boolean;
}

/** The race band's timing of one try. */
export interface RaceObservation {
    readonly fireDelayMs: number;
    /** The peer's change event minus our write's change event, both as the extension host saw them. */
    readonly offsetMs: number | null;
}

/** Our edit and the peer's of one element: how they were aimed, and what the canvas drew after the settle. */
export interface SameElementObservation {
    readonly elementId: string;
    readonly names: SameElementNames;
    readonly aim: SameElementAim;
    /** The band aim's fire delay of the peer after our Enter; `null` for the other aims. */
    readonly aimDelayMs: number | null;
    /** Why the aim was given up before Enter, such as an editor the primer's import did not reopen. */
    readonly aimMissed: string | null;
    /** The room the peer wrote on already held our name: no crossing. */
    readonly peerSawOurs: boolean;
    readonly editorOpenAtEnter: boolean;
    /** The peer's change was painted before Enter; `null` when it was not seen painted. */
    readonly peerShownBeforeEnter: boolean | null;
    readonly drawnLabel: string | null;
}

/** Why a try could not start from the chain the previous one left. */
export interface UncleanStart {
    readonly reason: string;
    /** A dirty document or tab, which criterion 7 counts. */
    readonly leftDirty: boolean;
}

/** The chain once the follow-up drag settled: designIQ saves after it, outside the try's window. */
export interface ChainAfterFollowUp {
    /** VS Code's renderer log from the try's end, the follow-up drag included. */
    readonly rendererLog: readonly LogLine[];
    readonly tabDirty: boolean;
    readonly documentDirty: boolean;
}

/** Everything one try recorded, before it is judged. */
export interface TryObservation {
    readonly scenario: ScenarioName;
    readonly tryIndex: number;
    readonly startedAt: number;
    /** The end of the act and its settle; the logs and notices are read up to here, before the follow-up drag. */
    readonly endedAt: number;
    /** The harness failed: the try says nothing about the chain. */
    readonly harnessError?: string;
    /** Absent when the scenario makes no local edit that should land. */
    readonly local?: LocalEditObservation;
    /** Absent when no peer change should stay in the room. */
    readonly peer?: { readonly landed: boolean };
    readonly roomText: string;
    readonly document: { readonly text: string; readonly isDirty: boolean } | null;
    readonly tabDirty: boolean;
    readonly canvas: CanvasObservation;
    readonly notices: readonly SeenNotice[];
    readonly ourLog: readonly LogLine[];
    readonly rendererLog: readonly LogLine[];
    readonly pageErrors: readonly string[];
    readonly followUp: FollowUpResult;
    /** Why the follow-up drag could not be made. */
    readonly followUpError?: string;
    /** Absent when the harness failed before the follow-up drag. */
    readonly afterFollowUp?: ChainAfterFollowUp;
    /** The previous try left the chain unclean, so this one started afresh. */
    readonly uncleanStart?: UncleanStart;
    readonly race?: RaceObservation;
    readonly undo?: UndoAfterPeerObservation;
    /** Ctrl+Z after an own edit on top of the peer's change. */
    readonly undoAfterOwnEdit?: UndoObservation;
    /** From the peer's write to its change drawn on our canvas. */
    readonly peerShown?: PeerShownObservation;
    readonly panelTiming?: PanelTiming;
    /** The panel's Name field in the frame painted with the peer's change. */
    readonly panelValueWhenShown?: string | null;
    /** How a drop held across the peer's change landed. */
    readonly dragDelta?: DragDelta;
    /** Scenario checks that failed, by a short name. */
    readonly findings?: readonly string[];
    readonly sameElement?: SameElementObservation;
    /** The clocks a lost edit's notice is timed by. */
    readonly lostEditClocks?: LostEditClocks;
    /** The document's texts as VS Code changed it during the try. */
    readonly documentTimeline?: readonly { readonly at: number; readonly text: string }[];
}
