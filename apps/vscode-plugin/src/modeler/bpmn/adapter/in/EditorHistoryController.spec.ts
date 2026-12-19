import { beforeEach, describe, expect, it, vi } from "vitest";

type Run = (...args: unknown[]) => Promise<void>;

const executeCommand = vi.fn();
const registered = new Map<string, Run>();
const refused = new Set<string>();
const tabListeners: Array<() => void> = [];
const activeTab: { input?: unknown } = {};
const openTabs: Array<{ input: unknown }> = [];

vi.mock("vscode", () => {
    class TabInputCustom {
        constructor(
            readonly uri: { toString(): string },
            readonly viewType: string,
        ) {}
    }
    class Uri {
        constructor(private readonly value: string) {}
        toString() {
            return this.value;
        }
    }
    const onTabEvent = (listener: () => void) => {
        tabListeners.push(listener);
        return { dispose: () => tabListeners.splice(tabListeners.indexOf(listener), 1) };
    };
    return {
        TabInputCustom,
        Uri,
        commands: {
            registerCommand: (id: string, run: Run) => {
                if (refused.has(id)) throw new Error(`command '${id}' already exists`);
                registered.set(id, run);
                return { dispose: () => registered.delete(id) };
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
                get all() {
                    return [{ tabs: openTabs }];
                },
                onDidChangeTabs: onTabEvent,
                onDidChangeTabGroups: onTabEvent,
            },
        },
    };
});

import { TabInputCustom, Uri } from "vscode";

import { BPMN_VIEW_TYPE, DMN_VIEW_TYPE } from "@miragon/bpmn-modeler-core";
import { EditorHistoryStepQuery } from "@miragon/bpmn-modeler-shared";

import {
    EditorHistoryController,
    REDO_IN_DIAGRAM_CMD,
    UNDO_IN_DIAGRAM_CMD,
} from "./EditorHistoryController";

const DIAGRAM = "file:///order.bpmn";
const RULES = "file:///rules.dmn";

const tabOf = (uri: string, viewType: string) =>
    new (
        TabInputCustom as unknown as new (uri: { toString(): string }, viewType: string) => unknown
    )({ toString: () => uri }, viewType);

const uriOf = (value: string) => new (Uri as unknown as new (value: string) => unknown)(value);

function setup({
    focused,
    open = [DIAGRAM],
    tabs = [tabOf(DIAGRAM, BPMN_VIEW_TYPE)],
}: { focused?: string; open?: string[]; tabs?: unknown[] } = {}) {
    openTabs.splice(0, openTabs.length, ...tabs.map((input) => ({ input })));
    const postMessage = vi.fn().mockResolvedValue(true);
    const logError = vi.fn();
    const activeEditorListeners: Array<() => void> = [];
    const editorStore = {
        getFocusedEditorId: () => focused,
        hasEditor: (editorId: string) => open.includes(editorId),
        postMessage,
        onDidChangeActiveEditor: (listener: () => void) => {
            activeEditorListeners.push(listener);
            return { dispose: vi.fn() };
        },
    };
    const subscriptions: Array<{ dispose(): unknown }> = [];
    new EditorHistoryController(editorStore as never, { logError } as never).register({
        subscriptions,
    } as never);
    const run = (command: string, ...args: unknown[]) => registered.get(command)!(...args);
    const changeTabs = () => tabListeners.forEach((listener) => listener());
    const changeActiveEditor = () => activeEditorListeners.forEach((listener) => listener());
    const dispose = () => subscriptions.forEach((subscription) => subscription.dispose());
    return { run, postMessage, logError, changeTabs, changeActiveEditor, dispose };
}

beforeEach(() => {
    executeCommand.mockReset();
    registered.clear();
    refused.clear();
    tabListeners.splice(0);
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
        ["a DMN editor", () => tabOf(RULES, DMN_VIEW_TYPE), [RULES]],
        ["no tab", () => undefined, [DIAGRAM]],
    ])("leaves %s VS Code's own undo", async (_, input, open) => {
        const { run, postMessage } = setup({ open });
        activeTab.input = input();

        await run(UNDO_IN_DIAGRAM_CMD);
        await run(REDO_IN_DIAGRAM_CMD);

        expect(postMessage).not.toHaveBeenCalled();
        expect(executeCommand.mock.calls).toEqual([["default:undo"], ["default:redo"]]);
    });

    // A user keybinding or another extension can run the command outside the shipped `when`.
    it("leaves a focused DMN editor VS Code's own undo", async () => {
        const { run, postMessage } = setup({
            focused: RULES,
            open: [DIAGRAM, RULES],
            tabs: [tabOf(DIAGRAM, BPMN_VIEW_TYPE), tabOf(RULES, DMN_VIEW_TYPE)],
        });
        activeTab.input = tabOf(RULES, DMN_VIEW_TYPE);

        await run(UNDO_IN_DIAGRAM_CMD);

        expect(postMessage).not.toHaveBeenCalled();
        expect(executeCommand).toHaveBeenCalledExactlyOnceWith("default:undo");
    });

    it("logs a step the diagram could not be asked for", async () => {
        const { run, postMessage, logError } = setup({ focused: DIAGRAM });
        postMessage.mockRejectedValueOnce(new Error("The active editor is hidden."));

        await run(UNDO_IN_DIAGRAM_CMD);

        expect(logError).toHaveBeenCalledOnce();
        expect(executeCommand).not.toHaveBeenCalled();
    });

    describe("VS Code's built-in undo and redo (Edit menu, palette, context menu)", () => {
        it.each(["undo", "redo"] as const)(
            "%s asks the BPMN editor of the active tab, never the document",
            async (step) => {
                activeTab.input = tabOf(DIAGRAM, BPMN_VIEW_TYPE);
                const { run, postMessage } = setup();

                await run(step);

                expect(postMessage).toHaveBeenCalledExactlyOnceWith(
                    DIAGRAM,
                    new EditorHistoryStepQuery(step),
                );
                expect(executeCommand).not.toHaveBeenCalled();
            },
        );

        it.each([
            [
                "a diff or merge pane, which has no editor session",
                () => tabOf(DIAGRAM, BPMN_VIEW_TYPE),
                [],
            ],
            ["a DMN editor", () => tabOf(RULES, DMN_VIEW_TYPE), [RULES]],
            ["a text tab", () => ({ uri: { toString: () => DIAGRAM } }), [DIAGRAM]],
            ["no tab", () => undefined, [DIAGRAM]],
        ])("are left to VS Code in %s", (_, input, open) => {
            activeTab.input = input();
            setup({ open });

            expect(registered.has("undo")).toBe(false);
            expect(registered.has("redo")).toBe(false);
        });

        it("follow the active tab", () => {
            activeTab.input = tabOf(DIAGRAM, BPMN_VIEW_TYPE);
            const { changeTabs } = setup();
            expect([...registered.keys()]).toEqual(expect.arrayContaining(["undo", "redo"]));

            activeTab.input = tabOf(RULES, DMN_VIEW_TYPE);
            changeTabs();
            expect(registered.has("undo")).toBe(false);

            activeTab.input = tabOf(DIAGRAM, BPMN_VIEW_TYPE);
            changeTabs();
            expect(registered.has("undo")).toBe(true);
        });

        it("are taken over once the active tab's editor session opens", () => {
            activeTab.input = tabOf(DIAGRAM, BPMN_VIEW_TYPE);
            const open: string[] = [];
            const { changeActiveEditor } = setup({ open });
            expect(registered.has("undo")).toBe(false);

            open.push(DIAGRAM);
            changeActiveEditor();

            expect(registered.has("undo")).toBe(true);
        });

        it("hand a context-menu undo of another resource, as the Search input, to VS Code", async () => {
            activeTab.input = tabOf(DIAGRAM, BPMN_VIEW_TYPE);
            const { run, postMessage } = setup();
            const searchInput = uriOf("search:/input");

            await run("undo", searchInput);
            await run("redo", searchInput);

            expect(postMessage).not.toHaveBeenCalled();
            expect(executeCommand.mock.calls).toEqual([
                ["default:undo", searchInput],
                ["default:redo", searchInput],
            ]);
        });

        it("hand over to VS Code when the BPMN tab lost focus before its tab event came", async () => {
            activeTab.input = tabOf(DIAGRAM, BPMN_VIEW_TYPE);
            const { run, postMessage } = setup();
            activeTab.input = undefined;

            await run("undo");

            expect(postMessage).not.toHaveBeenCalled();
            expect(executeCommand).toHaveBeenCalledExactlyOnceWith("default:undo");
        });

        it("are released with the extension", () => {
            activeTab.input = tabOf(DIAGRAM, BPMN_VIEW_TYPE);
            const { dispose } = setup();

            dispose();

            expect(registered.has("undo")).toBe(false);
            expect(registered.has("redo")).toBe(false);
        });

        // Another extension in the same extension host can hold the id.
        it("log a refused takeover once and keep the diagram's own commands", async () => {
            refused.add("undo");
            activeTab.input = tabOf(DIAGRAM, BPMN_VIEW_TYPE);
            const { run, postMessage, logError, changeTabs } = setup();
            changeTabs();

            expect(logError).toHaveBeenCalledOnce();
            expect(registered.has("redo")).toBe(false);
            await run(UNDO_IN_DIAGRAM_CMD);
            expect(postMessage).toHaveBeenCalledExactlyOnceWith(
                DIAGRAM,
                new EditorHistoryStepQuery("undo"),
            );
        });
    });
});
