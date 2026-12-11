import type { EditingLockReason } from "@miragon/bpmn-modeler-types/domain";

import { quoted } from "./lossWording";

/** Whether the surface accepts edits, and whether its lock already reported a refused one. */
export type EditingLockState =
    | { readonly kind: "editable" }
    | {
          readonly kind: "locked";
          readonly reason: EditingLockReason;
          readonly refusalReported: boolean;
      };

export const EDITABLE: EditingLockState = { kind: "editable" };

interface LockChange {
    readonly state: EditingLockState;
    readonly changed: boolean;
}

export function lockEditing(state: EditingLockState, reason: EditingLockReason): LockChange {
    if (state.kind === "locked") {
        return { state, changed: false };
    }
    return { state: { kind: "locked", reason, refusalReported: false }, changed: true };
}

export function unlockEditing(state: EditingLockState): LockChange {
    return { state: EDITABLE, changed: state.kind === "locked" };
}

export function isEditingLocked(state: EditingLockState): boolean {
    return state.kind === "locked";
}

/**
 * One report per lock: a user who keeps trying hears of it once, and the banner
 * says the rest. A refusal that drops text the user typed is always reported,
 * since the report is the only place that text survives.
 */
export function refuseEdit(
    state: EditingLockState,
    dropsTypedText = false,
): {
    readonly state: EditingLockState;
    readonly refused: boolean;
    readonly report: boolean;
} {
    if (state.kind === "editable") {
        return { state, refused: false, report: false };
    }
    if (state.refusalReported) {
        return { state, refused: true, report: dropsTypedText };
    }
    return { state: { ...state, refusalReported: true }, refused: true, report: true };
}

// Undo and redo reach the command stack, which refuses only a step it holds.
const RUNS_WHILE_LOCKED: ReadonlySet<string> = new Set([
    "copy",
    "stepZoom",
    "zoom",
    "moveCanvas",
    "selectElements",
    "lassoTool",
    "handTool",
    "find",
    "undo",
    "redo",
    "toggleLinting",
    "copySelectionAsImage",
    "toggleTokenSimulation",
    "togglePauseTokenSimulation",
    "resetTokenSimulation",
    "toggleTokenSimulationLog",
]);

// Listed so a spec can tell a new action of a live modeler from one these tables decided.
const EDITS: ReadonlySet<string> = new Set([
    "paste",
    "cut",
    "duplicate",
    "removeSelection",
    "moveSelection",
    "spaceTool",
    "globalConnectTool",
    "distributeElements",
    "alignElements",
    "setColor",
    "directEditing",
    "moveToOrigin",
    "replaceElement",
    "appendElement",
    "createElement",
]);

/** An editor action no table knows may edit, so the lock refuses it. */
export function editorActionWhileLocked(action: string): "run" | "refuse" {
    return RUNS_WHILE_LOCKED.has(action) ? "run" : "refuse";
}

/** Whether a table decided the action, rather than the default for an unknown one. */
export function classifiesEditorAction(action: string): boolean {
    return RUNS_WHILE_LOCKED.has(action) || EDITS.has(action);
}

// The hand moves the view and the lasso selects; every other drag edits once it starts.
const DRAGS_WHILE_LOCKED: ReadonlySet<string> = new Set([
    "hand",
    "hand.move",
    "lasso",
    "lasso.selection",
]);

export function dragAllowedWhileLocked(prefix: string): boolean {
    return DRAGS_WHILE_LOCKED.has(prefix);
}

// Palette entries by their `data-action`: the two that only move the view or select.
const PALETTE_ENTRIES_WHILE_LOCKED: ReadonlySet<string> = new Set(["hand-tool", "lasso-tool"]);

export function paletteEntryWhileLocked(action: string): boolean {
    return PALETTE_ENTRIES_WHILE_LOCKED.has(action);
}

const REFUSAL_REASON: Record<EditingLockReason, string> = {
    documentUnreadable: "the document cannot be read, and the diagram is read-only until it can",
};

/** The line a host logs for the edit a lock refused; a refused label names its typed text. */
export function refusedEditWarning(reason: EditingLockReason, typedText?: string): string {
    const edit = typedText === undefined ? "an edit" : `${quoted(typedText)} typed into a label`;
    return `Refused ${edit}: ${REFUSAL_REASON[reason]}`;
}
