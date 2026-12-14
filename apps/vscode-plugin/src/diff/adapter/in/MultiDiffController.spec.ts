import { beforeEach, describe, expect, it, vi } from "vitest";

const { executeCommand, showQuickPick, registered, tabListeners, tabState, fakeUri } = vi.hoisted(
    () => ({
        executeCommand: vi.fn(),
        showQuickPick: vi.fn(),
        registered: new Map<string, () => Promise<void>>(),
        tabListeners: [] as (() => void)[],
        tabState: { activeInput: undefined as unknown },
        /** A vscode `Uri` stand-in for an unencoded URI string. */
        fakeUri: (value: string) => ({
            path: value.replace(/^[a-z]+:(\/\/[^/]*)?/, "").split(/[?#]/)[0],
            toString: () => value,
        }),
    }),
);

vi.mock("vscode", () => {
    class TabInputTextDiff {
        constructor(
            readonly original: unknown,
            readonly modified: unknown,
        ) {}
    }
    const onTabsChanged = (listener: () => void) => {
        tabListeners.push(listener);
        return { dispose: vi.fn() };
    };
    return {
        TabInputTextDiff,
        commands: {
            registerCommand: (id: string, run: () => Promise<void>, thisArg: unknown) => {
                registered.set(id, run.bind(thisArg));
                return { dispose: vi.fn() };
            },
            executeCommand: (...args: unknown[]) => executeCommand(...args),
        },
        window: {
            showQuickPick: (...args: unknown[]) => showQuickPick(...args),
            tabGroups: {
                activeTabGroup: {
                    get activeTab() {
                        return { input: tabState.activeInput };
                    },
                },
                onDidChangeTabs: onTabsChanged,
                onDidChangeTabGroups: onTabsChanged,
            },
        },
        workspace: {
            asRelativePath: (uri: { path: string }) => uri.path.replace(/^\/repo\//, ""),
        },
        Uri: {
            file: (path: string) => fakeUri(`file://${path}`),
        },
    };
});

import { TabInputTextDiff } from "vscode";

import { NO_DIAGRAM_DIFF_IN_COMPARISON_TEXT } from "@miragon/bpmn-modeler-core";
import { RecordingNotifier } from "@miragon/bpmn-modeler-core/testing";

import {
    MULTI_DIFF_SHOWS_DIAGRAMS_KEY,
    MultiDiffController,
    OPEN_DIAGRAM_DIFF_COMMAND,
} from "./MultiDiffController";

const gitUri = (path: string, ref: string) =>
    fakeUri(`git:${path}?${JSON.stringify({ path, ref })}`);

const ORDER = [
    gitUri("/repo/flows/order.bpmn", "master"),
    gitUri("/repo/flows/order.bpmn", "feature"),
];
const RATES = [gitUri("/repo/rates.dmn", "master"), gitUri("/repo/rates.dmn", "feature")];
const HANDLER = [gitUri("/repo/Handler.java", "master"), gitUri("/repo/Handler.java", "feature")];

/** The tab input VS Code's multi diff editor exposes at runtime, a proposed API's `TabInputTextMultiDiff`. */
function multiDiff(...pairs: (typeof ORDER)[]) {
    const TextDiff = TabInputTextDiff as unknown as new (
        original: unknown,
        modified: unknown,
    ) => unknown;
    return { textDiffs: pairs.map(([before, after]) => new TextDiff(before, after)) };
}

function setup() {
    const bpmn = { openScmDiff: vi.fn().mockResolvedValue(undefined) };
    const dmn = { openScmDiff: vi.fn().mockResolvedValue(undefined) };
    const notifier = new RecordingNotifier();
    new MultiDiffController({ ".bpmn": bpmn, ".dmn": dmn } as never, notifier).register({
        subscriptions: [],
    } as never);
    const run = () => registered.get(OPEN_DIAGRAM_DIFF_COMMAND)!();
    const changeTabs = () => tabListeners.forEach((listener) => listener());
    return { bpmn, dmn, notifier, run, changeTabs };
}

const shownDiagramsKey = () =>
    executeCommand.mock.calls
        .filter(
            ([command, key]) => command === "setContext" && key === MULTI_DIFF_SHOWS_DIAGRAMS_KEY,
        )
        .map(([, , value]) => value as boolean);

beforeEach(() => {
    executeCommand.mockReset();
    showQuickPick.mockReset();
    registered.clear();
    tabListeners.length = 0;
    tabState.activeInput = undefined;
});

describe("MultiDiffController", () => {
    it("opens the one changed diagram of a branch comparison in its diagram diff", async () => {
        tabState.activeInput = multiDiff(HANDLER, ORDER);
        const { bpmn, dmn, run } = setup();

        await run();

        expect(showQuickPick).not.toHaveBeenCalled();
        expect(bpmn.openScmDiff).toHaveBeenCalledWith(ORDER[0], ORDER[1]);
        expect(dmn.openScmDiff).not.toHaveBeenCalled();
    });

    it("lets the user pick among several changed diagrams and opens the picked one in its format's diff", async () => {
        tabState.activeInput = multiDiff(ORDER, HANDLER, RATES);
        showQuickPick.mockImplementation(async (items: { label: string }[]) =>
            items.find(({ label }) => label === "rates.dmn"),
        );
        const { bpmn, dmn, run } = setup();

        await run();

        const [items] = showQuickPick.mock.calls[0] as [{ label: string; description: string }[]];
        expect(items.map(({ label, description }) => [label, description])).toEqual([
            ["order.bpmn", "flows"],
            ["rates.dmn", ""],
        ]);
        expect(dmn.openScmDiff).toHaveBeenCalledWith(RATES[0], RATES[1]);
        expect(bpmn.openScmDiff).not.toHaveBeenCalled();
    });

    it("opens nothing when the user dismisses the pick", async () => {
        tabState.activeInput = multiDiff(ORDER, RATES);
        showQuickPick.mockResolvedValue(undefined);
        const { bpmn, dmn, run } = setup();

        await run();

        expect(bpmn.openScmDiff).not.toHaveBeenCalled();
        expect(dmn.openScmDiff).not.toHaveBeenCalled();
    });

    it.each([
        ["a comparison that changes no diagram", multiDiff(HANDLER)],
        ["an editor that is no multi diff", { uri: fakeUri("file:///repo/order.bpmn") }],
        ["no editor", undefined],
    ])("says there is nothing to open for %s", async (_case, input) => {
        tabState.activeInput = input;
        const { bpmn, notifier, run } = setup();

        await run();

        expect(notifier.infos).toEqual([NO_DIAGRAM_DIFF_IN_COMPARISON_TEXT]);
        expect(bpmn.openScmDiff).not.toHaveBeenCalled();
    });

    it("offers the button only while the active multi diff changes a diagram", () => {
        tabState.activeInput = multiDiff(HANDLER);
        const { changeTabs } = setup();

        tabState.activeInput = multiDiff(HANDLER, ORDER);
        changeTabs();
        changeTabs();
        tabState.activeInput = undefined;
        changeTabs();

        expect(shownDiagramsKey()).toEqual([false, true, false]);
    });
});
