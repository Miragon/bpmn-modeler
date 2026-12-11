import { beforeEach, describe, expect, it, vi } from "vitest";

const executeCommand = vi.fn();
const registered = new Map<string, () => Promise<void>>();
const activeTab: { input?: unknown } = {};

vi.mock("vscode", () => {
    class TabInputCustom {
        constructor(
            readonly uri: { toString(): string },
            readonly viewType: string,
        ) {}
    }
    return {
        TabInputCustom,
        commands: {
            registerCommand: (id: string, run: () => Promise<void>) => {
                registered.set(id, run);
                return { dispose: vi.fn() };
            },
            executeCommand: (...args: unknown[]) => executeCommand(...args),
        },
        window: {
            tabGroups: {
                activeTabGroup: {
                    get activeTab() {
                        return activeTab;
                    },
                },
            },
        },
    };
});

import { TabInputCustom } from "vscode";

import { BPMN_VIEW_TYPE, DMN_VIEW_TYPE } from "@miragon/bpmn-modeler-core";
import { EditorHistoryStepQuery } from "@miragon/bpmn-modeler-shared";

import {
    EditorHistoryController,
    REDO_IN_DIAGRAM_CMD,
    UNDO_IN_DIAGRAM_CMD,
} from "./EditorHistoryController";

const DIAGRAM = "file:///order.bpmn";

function setup({ focused, open = [DIAGRAM] }: { focused?: string; open?: string[] } = {}) {
    const postMessage = vi.fn().mockResolvedValue(true);
    const logError = vi.fn();
    const editorStore = {
        getFocusedEditorId: () => focused,
        hasEditor: (editorId: string) => open.includes(editorId),
        postMessage,
    };
    new EditorHistoryController(editorStore as never, { logError } as never).register({
        subscriptions: [],
    } as never);
    const run = (command: string) => registered.get(command)!();
    return { run, postMessage, logError };
}

const tabOf = (uri: string, viewType: string) =>
    new (
        TabInputCustom as unknown as new (uri: { toString(): string }, viewType: string) => unknown
    )({ toString: () => uri }, viewType);

beforeEach(() => {
    executeCommand.mockReset();
    registered.clear();
    activeTab.input = undefined;
});

describe("EditorHistoryController", () => {
    it.each([
        [UNDO_IN_DIAGRAM_CMD, "undo"],
        [REDO_IN_DIAGRAM_CMD, "redo"],
    ] as const)("%s asks the focused diagram for its own %s", async (command, step) => {
        const { run, postMessage } = setup({ focused: DIAGRAM });

        await run(command);

        expect(postMessage).toHaveBeenCalledExactlyOnceWith(
            DIAGRAM,
            new EditorHistoryStepQuery(step),
        );
        expect(executeCommand).not.toHaveBeenCalled();
    });

    // The Command Palette can leave the diagram's panel inactive while its tab stays active.
    it("asks the diagram in the active tab when no editor reports focus", async () => {
        const { run, postMessage } = setup();
        activeTab.input = tabOf(DIAGRAM, BPMN_VIEW_TYPE);

        await run(UNDO_IN_DIAGRAM_CMD);

        expect(postMessage).toHaveBeenCalledExactlyOnceWith(
            DIAGRAM,
            new EditorHistoryStepQuery("undo"),
        );
    });

    it.each([
        [
            "a diff or merge pane, which has no editor session",
            () => tabOf(DIAGRAM, BPMN_VIEW_TYPE),
            [],
        ],
        ["a DMN editor", () => tabOf("file:///rules.dmn", DMN_VIEW_TYPE), ["file:///rules.dmn"]],
        ["no tab", () => undefined, [DIAGRAM]],
    ])("leaves %s VS Code's own undo", async (_, input, open) => {
        const { run, postMessage } = setup({ open });
        activeTab.input = input();

        await run(UNDO_IN_DIAGRAM_CMD);
        await run(REDO_IN_DIAGRAM_CMD);

        expect(postMessage).not.toHaveBeenCalled();
        expect(executeCommand.mock.calls).toEqual([["undo"], ["redo"]]);
    });

    it("logs a step the diagram could not be asked for", async () => {
        const { run, postMessage, logError } = setup({ focused: DIAGRAM });
        postMessage.mockRejectedValueOnce(new Error("The active editor is hidden."));

        await run(UNDO_IN_DIAGRAM_CMD);

        expect(logError).toHaveBeenCalledOnce();
        expect(executeCommand).not.toHaveBeenCalled();
    });
});
