import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    ApplyDiffHighlightsQuery,
    type BpmnPluginsQuery,
    CleanupReportCommand,
    CursorChangedCommand,
    DiffPlaneChangedCommand,
    DiagramFormattedCommand,
    DiffReadyCommand,
    DiffSelectionChangedCommand,
    DocumentFlushedCommand,
    DocumentImportedCommand,
    EditorPointerMovedCommand,
    EditorSelectionChangedCommand,
    ElementIdProposalsCommand,
    ElementIdsAppliedCommand,
    OpenElementIdReviewCommand,
    GetBpmnFileCommand,
    GetBpmnlintConfigCommand,
    GetBpmnModelerSettingCommand,
    GetClipboardCommand,
    GetDiagramAsSVGCommand,
    GetElementTemplateFileCommand,
    GetBpmnPluginsCommand,
    GetElementTemplatesCommand,
    GetFormPreviewCommand,
    GetFormReferenceStatusCommand,
    GetPropertiesPanelStateCommand,
    GetTextClipboardCommand,
    LanguageQuery,
    LogDebugCommand,
    LogErrorCommand,
    LogInfoCommand,
    LogWarningCommand,
    NavigateToImplementationCommand,
    NavigateToReferencedModelCommand,
    OpenScriptEditorCommand,
    OpenScriptEditorsCommand,
    RequestFocusCommand,
    SearchWorkspaceDefinitionsCommand,
    SetClipboardCommand,
    SetLintingEnabledCommand,
    SetPropertiesPanelStateCommand,
    SetTextClipboardCommand,
    ShowElementXmlChangesCommand,
    ShowInfoCommand,
    SwapCompareSidesCommand,
    SyncActivitiesCommand,
    SyncDocumentCommand,
    TakeFocusQuery,
    UpdateLintResultsCommand,
    UpdateScriptSourceCommand,
    UpdateScriptVariablesCommand,
    ViewportChangedCommand,
    WorkspaceDefinitionsQuery,
    type BpmnEditorCommandType,
    type BpmnDiffPaneCommandType,
    type MessageOfType,
    type Query,
    MergeStepListChangedCommand,
    PickMergeSideCommand,
    UnpickMergeCommand,
    OpenElementXmlMergeCommand,
    BuildMergeResultCommand,
    CompareMergeResultCommand,
    SwitchMergeComparisonCommand,
    MergePaneCommandsChangedCommand,
    PREVIEW_NO_PARTNER_PANE,
    previewRouteOf,
} from "@miragon/bpmn-modeler-shared";
import { computeDiff } from "@miragon/bpmn-modeler/diff";

import { MOCK_BPMN_XML, MOCK_NEUTRAL_BPMN_XML } from "../../../__fixtures__/mock-bpmn";
import { MOCK_DIFF_AFTER_XML, MOCK_DIFF_BEFORE_XML } from "../../../__fixtures__/mock-diff";
import type { BpmnWebviewCommand } from "../../../port/hostChannel";
import { PREVIEW_COMMANDS } from "./previewCommands";
import { PreviewHost } from "./previewHost";

vi.mock("@miragon/bpmn-modeler/diff", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@miragon/bpmn-modeler/diff")>();
    return { ...actual, computeDiff: vi.fn(actual.computeDiff) };
});

type Reply = { type: string } & Record<string, unknown>;

// Keyed by the closed lists, so a command added to one cannot skip the preview check below.
const BPMN_EDITOR_COMMANDS: { [Type in BpmnEditorCommandType]: MessageOfType<Type> } = {
    SyncDocumentCommand: new SyncDocumentCommand("<edited />", 1),
    DocumentFlushedCommand: new DocumentFlushedCommand(1),
    DocumentImportedCommand: new DocumentImportedCommand(1, 1200),
    LogDebugCommand: new LogDebugCommand("debug"),
    LogInfoCommand: new LogInfoCommand("info"),
    LogWarningCommand: new LogWarningCommand("warning"),
    LogErrorCommand: new LogErrorCommand("error"),
    ShowInfoCommand: new ShowInfoCommand("info"),
    RequestFocusCommand: new RequestFocusCommand(),
    GetBpmnFileCommand: new GetBpmnFileCommand(),
    GetDiagramAsSVGCommand: new GetDiagramAsSVGCommand(),
    GetElementTemplatesCommand: new GetElementTemplatesCommand(),
    GetBpmnPluginsCommand: new GetBpmnPluginsCommand(),
    GetBpmnlintConfigCommand: new GetBpmnlintConfigCommand(),
    GetBpmnModelerSettingCommand: new GetBpmnModelerSettingCommand(),
    GetPropertiesPanelStateCommand: new GetPropertiesPanelStateCommand(),
    SetPropertiesPanelStateCommand: new SetPropertiesPanelStateCommand(false),
    SetLintingEnabledCommand: new SetLintingEnabledCommand(false),
    UpdateLintResultsCommand: new UpdateLintResultsCommand({}, []),
    GetClipboardCommand: new GetClipboardCommand(),
    SetClipboardCommand: new SetClipboardCommand("<copied />"),
    GetTextClipboardCommand: new GetTextClipboardCommand(),
    SetTextClipboardCommand: new SetTextClipboardCommand("label"),
    NavigateToReferencedModelCommand: new NavigateToReferencedModelCommand("Form_1", "form"),
    NavigateToImplementationCommand: new NavigateToImplementationCommand(
        "com.example.Delegate",
        "javaClass",
    ),
    SyncActivitiesCommand: new SyncActivitiesCommand([]),
    GetFormReferenceStatusCommand: new GetFormReferenceStatusCommand(),
    GetFormPreviewCommand: new GetFormPreviewCommand(1, "Form_1", true),
    SearchWorkspaceDefinitionsCommand: new SearchWorkspaceDefinitionsCommand(1, "message", "order"),
    OpenScriptEditorCommand: new OpenScriptEditorCommand(
        "Task_1",
        "script-task",
        undefined,
        undefined,
        "js",
        "x",
    ),
    OpenScriptEditorsCommand: new OpenScriptEditorsCommand([]),
    UpdateScriptSourceCommand: new UpdateScriptSourceCommand(
        "Task_1",
        "script-task",
        undefined,
        "x",
    ),
    UpdateScriptVariablesCommand: new UpdateScriptVariablesCommand([]),
    DiagramFormattedCommand: new DiagramFormattedCommand("formatted", []),
    CleanupReportCommand: new CleanupReportCommand({ status: "reported", items: [] }, false),
    ElementIdProposalsCommand: new ElementIdProposalsCommand("listed", []),
    ElementIdsAppliedCommand: new ElementIdsAppliedCommand(),
    OpenElementIdReviewCommand: new OpenElementIdReviewCommand(),
    EditorSelectionChangedCommand: new EditorSelectionChangedCommand(["Task_1"]),
    EditorPointerMovedCommand: new EditorPointerMovedCommand({ x: 1, y: 2 }),
};

const DIFF_PANE_COMMANDS: { [Type in BpmnDiffPaneCommandType]: MessageOfType<Type> } = {
    DiffReadyCommand: new DiffReadyCommand(),
    ViewportChangedCommand: new ViewportChangedCommand({ x: 0, y: 0, width: 1, height: 1 }),
    CursorChangedCommand: new CursorChangedCommand(0),
    DiffPlaneChangedCommand: new DiffPlaneChangedCommand("Process_1"),
    SwapCompareSidesCommand: new SwapCompareSidesCommand(),
    LogErrorCommand: new LogErrorCommand("error"),
    ShowElementXmlChangesCommand: new ShowElementXmlChangesCommand("Task_1"),
    DiffSelectionChangedCommand: new DiffSelectionChangedCommand("Task_1"),
    MergeStepListChangedCommand: new MergeStepListChangedCommand("all"),
    PickMergeSideCommand: new PickMergeSideCommand("Task_1", "element"),
    UnpickMergeCommand: new UnpickMergeCommand("Task_1", "element"),
    OpenElementXmlMergeCommand: new OpenElementXmlMergeCommand("Task_1"),
    BuildMergeResultCommand: new BuildMergeResultCommand(),
    CompareMergeResultCommand: new CompareMergeResultCommand("incoming"),
    SwitchMergeComparisonCommand: new SwitchMergeComparisonCommand(),
    MergePaneCommandsChangedCommand: new MergePaneCommandsChangedCommand(["build"]),
};

const WEBVIEW_COMMANDS: readonly BpmnWebviewCommand[] = Object.values({
    ...BPMN_EDITOR_COMMANDS,
    ...DIFF_PANE_COMMANDS,
});

const ANSWERED_TYPES: ReadonlySet<string> = new Set([
    "GetBpmnFileCommand",
    "GetBpmnPluginsCommand",
    "GetElementTemplatesCommand",
    "GetBpmnModelerSettingCommand",
    "GetPropertiesPanelStateCommand",
    "RequestFocusCommand",
    "GetClipboardCommand",
    "GetTextClipboardCommand",
    "GetBpmnlintConfigCommand",
    "GetFormPreviewCommand",
    "SearchWorkspaceDefinitionsCommand",
    "DiffReadyCommand",
    "OpenElementXmlMergeCommand",
]);

describe("PreviewHost", () => {
    let replies: Reply[];
    const collectReply = (event: MessageEvent<Reply>) => replies.push(event.data);
    const repliesOfType = (type: string) => replies.filter((reply) => reply.type === type);

    function previewHost(search = "") {
        window.history.replaceState(null, "", `/${search}`);
        return new PreviewHost();
    }

    beforeEach(() => {
        replies = [];
        window.addEventListener("message", collectReply);
        vi.spyOn(console, "info").mockImplementation(() => undefined);
        vi.spyOn(console, "debug").mockImplementation(() => undefined);
    });

    afterEach(() => {
        window.removeEventListener("message", collectReply);
        window.history.replaceState(null, "", "/");
        vi.restoreAllMocks();
        vi.mocked(computeDiff).mockClear();
    });

    describe("document per ?mode=", () => {
        it.each([
            ["", MOCK_BPMN_XML, "c7", "modeler"],
            ["?mode=modeler", MOCK_BPMN_XML, "c7", "modeler"],
            ["?mode=neutral", MOCK_NEUTRAL_BPMN_XML, undefined, "modeler"],
            ["?mode=diff-before", MOCK_DIFF_BEFORE_XML, "c7", "viewer"],
            ["?mode=diff-after", MOCK_DIFF_AFTER_XML, "c7", "viewer"],
            ["?mode=merge-current", MOCK_DIFF_BEFORE_XML, "c7", "merge"],
            ["?mode=merge-incoming", MOCK_DIFF_AFTER_XML, "c7", "merge"],
        ])("serves %j as a %s document", (search, content, engine, viewerMode) => {
            previewHost(search).postMessage(new GetBpmnFileCommand());

            expect(repliesOfType("BpmnFileQuery")).toEqual([
                expect.objectContaining({ content, engine, viewerMode }),
            ]);
        });

        it.each([
            ["", true],
            ["?modeSwitch=none", false],
            ["?mode=neutral&modeSwitch=none", false],
        ])("offers the mode switch for %j: %s", (search, modeSwitch) => {
            previewHost(search).postMessage(new GetBpmnFileCommand());

            expect(repliesOfType("BpmnFileQuery")).toEqual([
                expect.objectContaining({ modeSwitch }),
            ]);
        });

        it("falls back to the modeler and says so for an unknown mode", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

            previewHost("?mode=bogus").postMessage(new GetBpmnFileCommand());

            expect(warn).toHaveBeenCalledWith(expect.stringContaining("Unknown ?mode=bogus"));
            expect(repliesOfType("BpmnFileQuery")[0]).toMatchObject({ content: MOCK_BPMN_XML });
        });

        it("treats an empty mode as the default without a warning", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

            previewHost("?mode=").postMessage(new GetBpmnFileCommand());

            expect(warn).not.toHaveBeenCalled();
        });
    });

    it.each<[BpmnWebviewCommand, string]>([
        [new GetElementTemplatesCommand(), "ElementTemplatesQuery"],
        [new GetBpmnPluginsCommand(), "BpmnPluginsQuery"],
        [new GetBpmnModelerSettingCommand(), "BpmnModelerSettingQuery"],
        [new GetPropertiesPanelStateCommand(), "PropertiesPanelStateQuery"],
        [new RequestFocusCommand(), "TakeFocusQuery"],
        [new GetClipboardCommand(), "ClipboardQuery"],
        [new GetTextClipboardCommand(), "TextClipboardQuery"],
        [new GetBpmnlintConfigCommand(), "BpmnlintResultsQuery"],
        [new GetFormPreviewCommand(1, "Form_1", true), "FormPreviewQuery"],
    ])("answers %o with a %s", (request, replyType) => {
        previewHost().postMessage(request);

        expect(replies.map((reply) => reply.type)).toEqual([replyType]);
    });

    it.each<
        [
            LogDebugCommand | LogInfoCommand | LogWarningCommand | LogErrorCommand,
            "debug" | "info" | "warn" | "error",
        ]
    >([
        [new LogDebugCommand("debug text"), "debug"],
        [new LogInfoCommand("info text"), "info"],
        [new LogWarningCommand("warning text"), "warn"],
        [new LogErrorCommand("error text"), "error"],
    ])("writes a %o to the console's %s", (command, level) => {
        const write = vi.spyOn(console, level).mockImplementation(() => undefined);

        previewHost().postMessage(command);

        expect(write).toHaveBeenCalledWith(command.message);
    });

    it("logs a caught error's stack under its message", () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

        previewHost().postMessage(
            new LogErrorCommand("Could not render", "Error: boom\n    at render"),
        );

        expect(error).toHaveBeenCalledWith("Could not render\nError: boom\n    at render");
    });

    it("seeds the state on the first update and merges later ones", () => {
        const host = previewHost();

        host.updateState({ mode: "view" });
        host.updateState({ panelVisible: false });

        expect(host.getState()).toEqual({ mode: "view", panelVisible: false });
    });

    it("answers a definition search for the request that asked", () => {
        previewHost().postMessage(new SearchWorkspaceDefinitionsCommand(7, "message", "order"));

        const [answer] = repliesOfType("WorkspaceDefinitionsQuery") as unknown as [
            WorkspaceDefinitionsQuery,
        ];
        expect(answer.requestId).toBe(7);
        expect(answer.definitions.map((definition) => definition.name)).toEqual(["OrderPlaced"]);
    });

    describe("plugin preview", () => {
        const PREVIEW_PLUGINS = [
            "Resize Tasks (rules)",
            "Reduced Palette (palette)",
            "Id Badges (overlays + style)",
            "Technical IDs (modeling command)",
            "Acme Moddle (moddle extension)",
            "Engine Flags (engine-specific)",
            "Probe (exposes the injector for checks)",
            "Throws While Loading",
        ];

        beforeEach(() => {
            // jsdom has no object URLs.
            Object.defineProperty(URL, "createObjectURL", {
                configurable: true,
                value: (blob: Blob) => `blob:${blob.type}`,
            });
        });

        afterEach(() => {
            Reflect.deleteProperty(URL, "createObjectURL");
        });

        it.each([
            ["", []],
            ["?plugins", PREVIEW_PLUGINS],
            ["?plugins=broken", [...PREVIEW_PLUGINS, "Broken Constructor"]],
        ])("serves the plugins of %j as script URLs", (search, names) => {
            previewHost(search).postMessage(new GetBpmnPluginsCommand());

            const [answer] = repliesOfType("BpmnPluginsQuery") as unknown as [BpmnPluginsQuery];
            expect(answer.plugins.map((plugin) => plugin.name)).toEqual(names);
            expect(
                answer.plugins.every((plugin) => plugin.scriptUrl === "blob:text/javascript"),
            ).toBe(true);
        });

        it("serves a plugin's style as a style URL", () => {
            previewHost("?plugins").postMessage(new GetBpmnPluginsCommand());

            const [answer] = repliesOfType("BpmnPluginsQuery") as unknown as [BpmnPluginsQuery];
            expect(
                answer.plugins.flatMap((plugin) => (plugin.styleUrl ? [plugin.name] : [])),
            ).toEqual(["Id Badges (overlays + style)"]);
        });
    });

    describe("merge preview", () => {
        it.each([
            ["?mode=merge-current", "before", "current"],
            ["?mode=merge-incoming", "after", "incoming"],
        ])(
            "sends the %s pane its recorded merge states once it is ready",
            (search, side, captionSide) => {
                previewHost(search).postMessage(new DiffReadyCommand());

                expect(repliesOfType("ApplyDiffHighlightsQuery")).toEqual([]);
                expect(repliesOfType("ApplyMergeStatesQuery")).toEqual([
                    expect.objectContaining({
                        side,
                        states: expect.objectContaining({
                            caption: expect.objectContaining({ side: captionSide }),
                            openConflicts: 2,
                        }),
                    }),
                ]);
            },
        );

        it.each([
            ["?mode=merge-current&mergeXml=accept", "before"],
            ["?mode=merge-incoming&mergeXml=refuse", "after"],
        ])("offers Merge XML once the pane of %j is ready", (search, side) => {
            previewHost(search).postMessage(new DiffReadyCommand());

            expect(repliesOfType("ApplyMergeStatesQuery")).toEqual([
                expect.objectContaining({
                    side,
                    offers: { elementXmlChanges: true, elementXmlMerge: true },
                }),
            ]);
        });

        it.each(["?mode=merge-incoming", "?mode=merge-incoming&mergeXml=bogus"])(
            "offers only Show XML changes for %j",
            (search) => {
                previewHost(search).postMessage(new DiffReadyCommand());

                expect(repliesOfType("ApplyMergeStatesQuery")).toEqual([
                    expect.objectContaining({
                        offers: { elementXmlChanges: true, elementXmlMerge: false },
                    }),
                ]);
            },
        );

        it.each([
            ["?mode=merge-incoming&mergeXml=accept", "after", true],
            ["?mode=merge-current&mergeXml=refuse", "before", false],
            ["?mode=diff-before&mergeXml=accept", "before", true],
        ])("answers Merge XML for %j as a finished merge", (search, side, applied) => {
            previewHost(search).postMessage(new OpenElementXmlMergeCommand("ServiceTask_1"));

            expect(repliesOfType("ApplyMergeStatesQuery")).toEqual([
                expect.objectContaining({
                    side,
                    states: expect.objectContaining({
                        lastOutcome: expect.objectContaining({
                            applied,
                            elementId: "ServiceTask_1",
                        }),
                    }),
                }),
            ]);
        });

        it.each([
            "?mode=merge-incoming",
            "?mode=merge-incoming&mergeXml=bogus",
            "?mergeXml=accept",
        ])("leaves Merge XML unanswered for %j", (search) => {
            previewHost(search).postMessage(new OpenElementXmlMergeCommand("ServiceTask_1"));

            expect(replies).toEqual([]);
        });
    });

    describe("diff preview", () => {
        it.each([
            ["?mode=diff-before", "before", "before.bpmn"],
            ["?mode=diff-after", "after", "after.bpmn"],
        ])("paints the %s pane once it is ready", async (search, side, paneFilename) => {
            const expected = await computeDiff(MOCK_DIFF_BEFORE_XML, MOCK_DIFF_AFTER_XML);
            vi.mocked(computeDiff).mockClear();

            previewHost(search).postMessage(new DiffReadyCommand());

            await vi.waitFor(() =>
                expect(repliesOfType("ApplyDiffHighlightsQuery")).toHaveLength(1),
            );
            const [highlights] = repliesOfType(
                "ApplyDiffHighlightsQuery",
            ) as unknown as ApplyDiffHighlightsQuery[];
            expect(highlights).toMatchObject({
                side,
                origin: "compare-files",
                paneFilename,
                elementXmlChanges: true,
                counts: expected.counts,
                navigationOrder: expected.navigationOrder,
            });
            const { added, removed, changed, layoutChanged } = highlights.counts;
            expect(added + removed + changed + layoutChanged).toBeGreaterThan(0);
        });

        it("computes the fixture diff only once per preview", async () => {
            const host = previewHost("?mode=diff-after");

            host.postMessage(new DiffReadyCommand());
            await vi.waitFor(() =>
                expect(repliesOfType("ApplyDiffHighlightsQuery")).toHaveLength(1),
            );
            host.postMessage(new DiffReadyCommand());
            await vi.waitFor(() =>
                expect(repliesOfType("ApplyDiffHighlightsQuery")).toHaveLength(2),
            );

            expect(computeDiff).toHaveBeenCalledOnce();
        });

        it("leaves the pane unpainted when the fixture diff fails", async () => {
            const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
            vi.mocked(computeDiff).mockRejectedValueOnce(new Error("moddle failed"));

            previewHost("?mode=diff-after").postMessage(new DiffReadyCommand());

            await vi.waitFor(() =>
                expect(error).toHaveBeenCalledWith(
                    expect.stringContaining("Failed to compute mock diff"),
                    expect.any(Error),
                ),
            );
            expect(repliesOfType("ApplyDiffHighlightsQuery")).toHaveLength(0);
        });

        it("ignores a ready pane outside the diff modes", async () => {
            previewHost().postMessage(new DiffReadyCommand());
            await new Promise((resolve) => setTimeout(resolve, 0));

            expect(computeDiff).not.toHaveBeenCalled();
            expect(replies).toEqual([]);
        });
    });

    it.each<BpmnWebviewCommand>(WEBVIEW_COMMANDS)(
        "takes a $type from the webview without throwing",
        (command) => {
            vi.spyOn(console, "warn").mockImplementation(() => undefined);
            vi.spyOn(console, "error").mockImplementation(() => undefined);
            const host = previewHost();

            expect(() => host.postMessage(command)).not.toThrow();
        },
    );

    // A merge pane that offers Merge XML answers the most commands, so a reply any other mode sends shows here too.
    it.each(WEBVIEW_COMMANDS.filter((command) => !ANSWERED_TYPES.has(command.type)))(
        "sends nothing back for a $type",
        (command) => {
            vi.spyOn(console, "warn").mockImplementation(() => undefined);
            vi.spyOn(console, "error").mockImplementation(() => undefined);

            previewHost("?mode=merge-incoming&mergeXml=accept").postMessage(command);

            expect(replies).toEqual([]);
        },
    );

    it.each(
        WEBVIEW_COMMANDS.flatMap((command) => {
            const route = previewRouteOf(PREVIEW_COMMANDS, command.type);
            return "ignored" in route ? [{ command, reason: route.ignored }] : [];
        }),
    )("says why it drops a $command.type", ({ command, reason }) => {
        const debug = vi.spyOn(console, "debug").mockImplementation(() => undefined);

        previewHost().postMessage(command);

        expect(debug).toHaveBeenCalledWith(expect.stringContaining(reason), command);
    });

    it.each(["CursorChangedCommand", "MergeStepListChangedCommand"])(
        "drops a %s for the shared partner-pane reason and says what the pane does locally",
        (type) => {
            const route = previewRouteOf(PREVIEW_COMMANDS, type);
            const reason = "ignored" in route ? route.ignored : "";
            const sharedStart = `${PREVIEW_NO_PARTNER_PANE}; `;

            expect(reason.slice(0, sharedStart.length)).toBe(sharedStart);
            expect(reason.length).toBeGreaterThan(sharedStart.length);
        },
    );

    it("shows an info message in the console", () => {
        const info = vi.spyOn(console, "info").mockImplementation(() => undefined);

        previewHost().postMessage(new ShowInfoCommand("saved"));

        expect(info).toHaveBeenCalledWith(expect.any(String), "saved");
    });

    it.each(["toString", "constructor", "hasOwnProperty"])(
        "rejects a message whose type names the inherited %s",
        (type) => {
            const host = previewHost();

            // @ts-expect-error No command has this type.
            expect(() => host.postMessage({ type })).toThrow(`Unknown message type: ${type}`);
        },
    );

    it.each<Query>([new LanguageQuery("de"), new TakeFocusQuery()])(
        "rejects a $type, which only the host sends",
        (query) => {
            const host = previewHost();

            // @ts-expect-error The webview's channel takes no query.
            expect(() => host.postMessage(query)).toThrow(`Unknown message type: ${query.type}`);
        },
    );

    it("rejects a command of another surface", () => {
        const host = previewHost();

        // @ts-expect-error The webview's channel takes no template-editor command.
        expect(() => host.postMessage(new GetElementTemplateFileCommand())).toThrow(
            "Unknown message type: GetElementTemplateFileCommand",
        );
    });
});
