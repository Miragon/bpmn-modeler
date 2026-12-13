import { describe, expect, expectTypeOf, it, vi } from "vitest";

import { UndoHistoryNotice, undoHistoryResetText } from "@miragon/bpmn-modeler-editor-chrome";
import type { EditorHistoryStep, HistoryMove } from "@miragon/bpmn-modeler-shared";
import type { CommandStackCall } from "@miragon/bpmn-modeler/unpublished-editing";

import type { SurfaceHandle } from "../../port/surface";
import { watchUndoHistory } from "./surfaceUndoHistory";

type ChangedListener = (event: { trigger?: unknown }) => void;

/** A command stack with `undoable` steps behind its cursor and `redoable` ones ahead. */
function fakeSurface({ undoable = 0, redoable = 0 } = {}) {
    const taken: EditorHistoryStep[] = [];
    const changed: ChangedListener[] = [];
    const position = { undoable, redoable };
    const commandStack = {
        canUndo: () => position.undoable > 0,
        canRedo: () => position.redoable > 0,
        undo: () => {
            if (position.undoable === 0) return;
            position.undoable--;
            position.redoable++;
            taken.push("undo");
        },
        redo: () => {
            if (position.redoable === 0) return;
            position.redoable--;
            position.undoable++;
            taken.push("redo");
        },
    };
    const eventBus = {
        on: (event: string, listener: ChangedListener) => {
            if (event === "commandStack.changed") changed.push(listener);
        },
    };
    const services: Record<string, unknown> = { commandStack, eventBus };
    const surface = {
        newDiagram: vi.fn(),
        getService: (name: string) => services[name],
        onCommandStackChanged: vi.fn(),
    };
    return {
        surface: surface as unknown as SurfaceHandle,
        commandStack,
        taken,
        fireChanged: (trigger: unknown) => changed.forEach((listener) => listener({ trigger })),
    };
}

function setup({ offered = true, pageBeforeHadHistory = false, stepUnanswered = false } = {}) {
    const shown: string[] = [];
    const notice = new UndoHistoryNotice(
        { show: (text) => shown.push(text) },
        { hadHistory: () => pageBeforeHadHistory, remember: () => {} },
    );
    const asked: EditorHistoryStep[] = [];
    const noted: HistoryMove[] = [];
    const ownHistory = {
        offered: () => offered,
        stepUnanswered: () => stepUnanswered,
        ask: async (step: EditorHistoryStep) => {
            asked.push(step);
        },
        noteMove: (move: HistoryMove) => noted.push(move),
    };
    return { notice, ownHistory, shown, asked, noted };
}

describe("watchUndoHistory", () => {
    it.each<EditorHistoryStep>(["undo", "redo"])(
        "asks the host's own-edit history for a %s the page's stack cannot take",
        (step) => {
            const { notice, ownHistory, asked } = setup();
            const { surface, commandStack, taken } = fakeSurface();
            watchUndoHistory(surface, notice, ownHistory);

            commandStack[step]();

            expect(asked).toEqual([step]);
            expect(taken).toEqual([]);
        },
    );

    it("takes a step its own stack holds on the page, without asking", () => {
        const { notice, ownHistory, asked } = setup();
        const { surface, commandStack, taken } = fakeSurface({ undoable: 1 });
        watchUndoHistory(surface, notice, ownHistory);

        commandStack.undo();

        expect(taken).toEqual(["undo"]);
        expect(asked).toEqual([]);
    });

    it.each<EditorHistoryStep>(["undo", "redo"])(
        "sends a %s the page's stack holds to the host while a step asked of it is unanswered",
        (step) => {
            const { notice, ownHistory, asked } = setup({ stepUnanswered: true });
            const { surface, commandStack, taken } = fakeSurface({ undoable: 1, redoable: 1 });
            watchUndoHistory(surface, notice, ownHistory);

            commandStack[step]();

            expect(asked).toEqual([step]);
            expect(taken).toEqual([]);
        },
    );

    it("leaves the hint to the host's answer when it asks the host", () => {
        const { notice, ownHistory, shown } = setup({ pageBeforeHadHistory: true });
        const { surface, commandStack } = fakeSurface();
        watchUndoHistory(surface, notice, ownHistory);

        commandStack.undo();

        expect(shown).toEqual([]);
    });

    it("says why on the page when the host keeps no history, as IntelliJ", () => {
        const { notice, ownHistory, shown, asked } = setup({
            offered: false,
            pageBeforeHadHistory: true,
        });
        const { surface, commandStack } = fakeSurface();
        watchUndoHistory(surface, notice, ownHistory);

        commandStack.undo();

        expect(shown).toEqual([undoHistoryResetText("pageReloaded")]);
        expect(asked).toEqual([]);
    });

    it("notes every move of the stack and nothing a clear does", () => {
        const { notice, ownHistory, noted } = setup();
        const { surface, fireChanged } = fakeSurface();
        watchUndoHistory(surface, notice, ownHistory);

        for (const trigger of ["execute", "undo", "redo", "clear", null]) fireChanged(trigger);

        expect(noted).toEqual(["execute", "undo", "redo"]);
    });

    it("reads the kernel's command stack calls as the protocol's history moves", () => {
        expectTypeOf<CommandStackCall>().toEqualTypeOf<HistoryMove>();
    });
});
