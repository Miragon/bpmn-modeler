import { describe, expect, it } from "vitest";

import {
    classifiesEditorAction,
    EDITABLE,
    type EditingLockState,
    editorActionWhileLocked,
    dragAllowedWhileLocked,
    lockEditing,
    paletteEntryWhileLocked,
    refuseEdit,
    refusedEditWarning,
    unlockEditing,
} from "./editingLock";

const LOCKED: EditingLockState = {
    kind: "locked",
    reason: "documentUnreadable",
    refusalReported: false,
};

describe("lockEditing", () => {
    it("locks an editable surface", () => {
        expect(lockEditing(EDITABLE, "documentUnreadable")).toEqual({
            state: LOCKED,
            changed: true,
        });
    });

    it("keeps a locked surface's report state when it is locked again", () => {
        const reported: EditingLockState = { ...LOCKED, refusalReported: true };

        expect(lockEditing(reported, "documentUnreadable")).toEqual({
            state: reported,
            changed: false,
        });
    });
});

describe("unlockEditing", () => {
    it.each<{ name: string; state: EditingLockState; changed: boolean }>([
        { name: "a locked surface", state: LOCKED, changed: true },
        {
            name: "a locked surface that reported",
            state: { ...LOCKED, refusalReported: true },
            changed: true,
        },
        { name: "an editable surface", state: EDITABLE, changed: false },
    ])("unlocks $name: changed $changed", ({ state, changed }) => {
        expect(unlockEditing(state)).toEqual({ state: EDITABLE, changed });
    });
});

describe("refuseEdit", () => {
    it("refuses nothing on an editable surface", () => {
        expect(refuseEdit(EDITABLE)).toEqual({ state: EDITABLE, refused: false, report: false });
    });

    it("reports the first refusal of a lock and none after it", () => {
        const first = refuseEdit(LOCKED);
        const second = refuseEdit(first.state);

        expect(first).toEqual({
            state: { ...LOCKED, refusalReported: true },
            refused: true,
            report: true,
        });
        expect(second).toEqual({ state: first.state, refused: true, report: false });
    });

    it("reports again in the next lock after an unlock", () => {
        const reported = refuseEdit(LOCKED).state;
        const relocked = lockEditing(unlockEditing(reported).state, "documentUnreadable").state;

        expect(refuseEdit(relocked).report).toBe(true);
    });

    it("reports a refusal that drops typed text even after the first", () => {
        const reported = refuseEdit(LOCKED).state;

        expect(refuseEdit(reported, true)).toEqual({
            state: reported,
            refused: true,
            report: true,
        });
    });

    it("counts a first refusal that drops typed text as the lock's report", () => {
        const first = refuseEdit(LOCKED, true);

        expect(first.report).toBe(true);
        expect(refuseEdit(first.state).report).toBe(false);
    });
});

describe("editorActionWhileLocked", () => {
    it.each([
        "copy",
        "stepZoom",
        "zoom",
        "moveCanvas",
        "selectElements",
        "lassoTool",
        "handTool",
        "find",
        "toggleLinting",
        "copySelectionAsImage",
        "toggleTokenSimulation",
        "togglePauseTokenSimulation",
        "resetTokenSimulation",
        "toggleTokenSimulationLog",
    ])("runs %s, which changes no content", (action) => {
        expect(editorActionWhileLocked(action)).toBe("run");
    });

    it.each(["undo", "redo"])(
        "leaves %s to the command stack, which refuses only a real step",
        (action) => {
            expect(editorActionWhileLocked(action)).toBe("run");
        },
    );

    it.each([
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
        "anActionNoTableKnows",
    ])("refuses %s, which edits or may", (action) => {
        expect(editorActionWhileLocked(action)).toBe("refuse");
    });
});

describe("classifiesEditorAction", () => {
    it.each([
        { action: "copy", classified: true },
        { action: "paste", classified: true },
        { action: "undo", classified: true },
        { action: "anActionNoTableKnows", classified: false },
    ])("$action: $classified", ({ action, classified }) => {
        expect(classifiesEditorAction(action)).toBe(classified);
    });
});

describe("dragAllowedWhileLocked", () => {
    it.each([
        { prefix: "hand", allowed: true },
        { prefix: "hand.move", allowed: true },
        { prefix: "lasso", allowed: true },
        { prefix: "lasso.selection", allowed: true },
        { prefix: "shape.move", allowed: false },
        { prefix: "create", allowed: false },
        { prefix: "connect", allowed: false },
        { prefix: "resize", allowed: false },
        { prefix: "bendpoint.move", allowed: false },
        { prefix: "connectionSegment.move", allowed: false },
        { prefix: "spaceTool.selection", allowed: false },
        { prefix: "spaceTool", allowed: false },
        { prefix: "global-connect", allowed: false },
        { prefix: "aDragNoTableKnows", allowed: false },
    ])("$prefix: $allowed", ({ prefix, allowed }) => {
        expect(dragAllowedWhileLocked(prefix)).toBe(allowed);
    });
});

describe("paletteEntryWhileLocked", () => {
    it.each([
        { action: "hand-tool", usable: true },
        { action: "lasso-tool", usable: true },
        { action: "space-tool", usable: false },
        { action: "global-connect-tool", usable: false },
        { action: "create.task", usable: false },
        { action: "create.start-event", usable: false },
        { action: "", usable: false },
    ])("$action: $usable", ({ action, usable }) => {
        expect(paletteEntryWhileLocked(action)).toBe(usable);
    });
});

describe("refusedEditWarning", () => {
    it("says why the edit was refused", () => {
        expect(refusedEditWarning("documentUnreadable")).toBe(
            "Refused an edit: the document cannot be read, and the diagram is read-only until it can",
        );
    });

    it("names the typed text of a refused label", () => {
        expect(refusedEditWarning("documentUnreadable", "Review order")).toBe(
            'Refused "Review order" typed into a label: the document cannot be read, and the diagram is read-only until it can',
        );
    });
});
