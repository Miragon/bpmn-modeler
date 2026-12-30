import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { NavigationFeature } from "../../../navigation/composition/NavigationFeature";
import { ScriptEditorFeature } from "../../../scriptTask/composition/ScriptEditorFeature";
import { ScriptVariableStore } from "../../../scriptTask/domain/ScriptVariableStore";
import { ScriptUri } from "../../../scriptTask/domain/ScriptUri";
import { SCRIPT_STREAM_DEBOUNCE_MS } from "../../../scriptTask/service/ScriptContentStream";
import { ScriptFileStore } from "../../../scriptTask/service/ScriptFileStore";
import type { PresenceFeature } from "../../../presence/composition/PresenceFeature";
import type { CodeLinkFeature } from "../../../codeLink/composition/CodeLinkFeature";

import {
    BPMN_EDITOR_COMMAND_TYPES,
    BpmnEditorCommandType,
    BpmnFileQuery,
    BpmnlintResultsQuery,
    BpmnPluginsQuery,
    Command,
    DocumentFlushedCommand,
    DocumentImportedCommand,
    FlushDocumentQuery,
    GetBpmnFileCommand,
    HiddenElementTemplatesQuery,
    GetBpmnModelerSettingCommand,
    GetPropertiesPanelStateCommand,
    LogWarningCommand,
    PeerPresenceQuery,
    SetLintingEnabledCommand,
    SyncDocumentCommand,
    UpdateOpenScriptEditorsQuery,
    UpdateScriptContentQuery,
    UpdateScriptSourceCommand,
} from "@miragon/bpmn-modeler-shared";
import type { PageEditLoss } from "@miragon/bpmn-modeler-types/domain";

import { allowanceRowOf } from "../../../kernel/domain/allowance";
import { RULE_PACKAGE_CONTENT_HASH_PREFIX } from "../../../kernel/domain/approvalRowKind";
import { templatePreferenceChange } from "../../../kernel/domain/templatePreferences";
import { toWorkspacePath } from "../../../kernel/domain/workspacePath";
import { ArtifactService } from "../../../kernel/service/ArtifactService";
import { QuestionQueue } from "../../../kernel/service/QuestionQueue";
import { EditorSessionParticipant } from "../../../editorSession/domain/EditorSessionParticipant";
import { NOTICE_DELAY_MS } from "../../../editorSession/domain/droppedEditFold";
import { DocumentFlushService } from "../../../editorSession/service/DocumentFlushService";
import { PARK_FLUSH_TIMEOUT_MS } from "../../../editorSession/service/HiddenPageParking";
import { PendingEditsFlush } from "../../../editorSession/service/PendingEditsFlush";
import { MessageRoute } from "../../../editorSession/service/WebviewMessageRouter";
import { DocumentRenderParticipant } from "../../../editorSession/service/DocumentRenderParticipant";
import {
    createTestHost,
    FakeEditorHandle,
    HANDLED,
    ignored,
    InMemoryInstalledPackages,
    RecordingAddOnView,
    RecordingScriptEditor,
    routesOf,
    ScriptedReview,
    TestHost,
} from "../../../testing";
import { AddOnsFeature } from "../../../addOns/composition/AddOnsFeature";
import { BpmnPluginsFeature } from "../../../bpmnPlugins/composition/BpmnPluginsFeature";
import {
    RULE_PACKAGE_APPROVAL_NOTICE_ID,
    RULE_PACKAGE_APPROVAL_PROMPT_ID,
} from "../domain/rulePackageApproval";
import {
    BpmnEditorContributions,
    BpmnEditorFeature,
    BpmnEditorHostExtensions,
    DOCUMENT_SYNC_COMMAND_TYPES,
} from "./BpmnEditorFeature";
import { BpmnlintParticipant } from "../service/BpmnlintParticipant";
import { BpmnSettingsParticipant } from "../service/BpmnSettingsParticipant";
import { ElementTemplatesParticipant } from "../service/ElementTemplatesParticipant";
import { EngineVersionStatusBarParticipant } from "../service/EngineVersionStatusBarParticipant";
import { ElementIdReviewParticipant } from "../service/ElementIdReviewParticipant";

const DIAGRAM = "/work/order.bpmn";
const C7_XML =
    '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.22.0"></bpmn:definitions>';

/** A command whose payload the recording handlers never read. */
class RecordedCommand extends Command {
    constructor(type: BpmnEditorCommandType) {
        super(type);
    }
}

/** Every BPMN editor command on a host that supplies every capability. */
const FULL_HOST_ROUTES: Record<BpmnEditorCommandType, MessageRoute> = {
    SyncDocumentCommand: HANDLED,
    DocumentFlushedCommand: HANDLED,
    DocumentImportedCommand: HANDLED,
    LogDebugCommand: HANDLED,
    LogInfoCommand: HANDLED,
    LogWarningCommand: HANDLED,
    LogErrorCommand: HANDLED,
    ShowInfoCommand: HANDLED,
    RequestFocusCommand: HANDLED,
    GetBpmnFileCommand: HANDLED,
    GetDiagramAsSVGCommand: ignored("the SVG export awaits this reply outside the router"),
    GetElementTemplatesCommand: HANDLED,
    GetBpmnPluginsCommand: HANDLED,
    GetBpmnlintConfigCommand: HANDLED,
    GetBpmnModelerSettingCommand: HANDLED,
    GetPropertiesPanelStateCommand: HANDLED,
    SetPropertiesPanelStateCommand: HANDLED,
    SetLintingEnabledCommand: HANDLED,
    UpdateLintResultsCommand: HANDLED,
    GetClipboardCommand: HANDLED,
    SetClipboardCommand: HANDLED,
    GetTextClipboardCommand: HANDLED,
    SetTextClipboardCommand: HANDLED,
    NavigateToReferencedModelCommand: HANDLED,
    NavigateToImplementationCommand: HANDLED,
    SyncActivitiesCommand: HANDLED,
    GetFormReferenceStatusCommand: HANDLED,
    GetFormPreviewCommand: HANDLED,
    SearchWorkspaceDefinitionsCommand: HANDLED,
    OpenScriptEditorCommand: HANDLED,
    OpenScriptEditorsCommand: HANDLED,
    UpdateScriptSourceCommand: HANDLED,
    UpdateScriptVariablesCommand: HANDLED,
    DiagramFormattedCommand: HANDLED,
    CleanupReportCommand: HANDLED,
    ElementIdProposalsCommand: HANDLED,
    ElementIdsAppliedCommand: HANDLED,
    OpenElementIdReviewCommand: HANDLED,
    EditorSelectionChangedCommand: HANDLED,
    EditorPointerMovedCommand: HANDLED,
};

const OWN_PLUMBING = ignored("the host's own plumbing owns the document");

/** What a host that supplies no optional capability gets instead. */
const BARE_HOST_ROUTES: Record<BpmnEditorCommandType, MessageRoute> = {
    ...FULL_HOST_ROUTES,
    GetBpmnFileCommand: OWN_PLUMBING,
    SyncDocumentCommand: OWN_PLUMBING,
    DocumentFlushedCommand: OWN_PLUMBING,
    SetLintingEnabledCommand: ignored("the host has no linting switch"),
    SetPropertiesPanelStateCommand: ignored("the host does not keep the panel visibility"),
    EditorSelectionChangedCommand: ignored("the host shares no selection"),
    EditorPointerMovedCommand: ignored("the host shares no pointer"),
};

/** Contributions whose handlers and participants only record that they ran. */
function recordingContributions(
    calls: string[],
    onScriptResync: () => void,
    scriptWriters: string[] = [],
): BpmnEditorContributions {
    const participant = (name: string): EditorSessionParticipant => ({
        onResolve: () => {
            calls.push(`${name} resolved`);
        },
    });
    const handler = (name: string) => () => {
        calls.push(name);
    };
    return {
        navigation: {
            commandHandlers: {
                NavigateToReferencedModelCommand: handler("navigate to model"),
                GetFormReferenceStatusCommand: handler("form reference status"),
                GetFormPreviewCommand: handler("form preview"),
            },
            participant: participant("navigation"),
        },
        definitionSearch: {
            commandHandlers: { SearchWorkspaceDefinitionsCommand: handler("search definitions") },
            participant: participant("definitionSearch"),
        },
        deploymentStatus: participant("deploymentStatus"),
        scriptEditor: {
            commandHandlers: {
                OpenScriptEditorCommand: handler("open script"),
                OpenScriptEditorsCommand: handler("open scripts"),
                UpdateScriptSourceCommand: handler("update script source"),
                UpdateScriptVariablesCommand: handler("update script variables"),
                GetBpmnModelerSettingCommand: () => {
                    calls.push("resync scripts");
                    onScriptResync();
                },
                DocumentImportedCommand: handler("script page imported"),
            },
            pageBooted: handler("script page booted"),
            participant: participant("scriptEditor"),
            document: {
                serve: (_report, writer) => {
                    if (writer) scriptWriters.push("served");
                },
                drain: async () => undefined,
            },
        },
        codeLink: {
            commandHandlers: {
                NavigateToImplementationCommand: handler("navigate to implementation"),
                SyncActivitiesCommand: handler("sync activities"),
            },
            participant: participant("codeLink"),
        },
    };
}

type HostCapabilities = "full" | "bare";

function createFeature(
    capabilities: HostCapabilities = "full",
    rendering: BpmnEditorHostExtensions["rendering"] = "host-driven",
    onScriptResync: () => void = () => undefined,
    {
        servesPlugins = false,
        showsPeers = false,
        keepsSwitches = false,
        undoHintAfterReopen,
        scriptEditorOf,
        flushesDocument = false,
    }: {
        servesPlugins?: boolean;
        showsPeers?: boolean;
        keepsSwitches?: boolean;
        undoHintAfterReopen?: boolean;
        scriptEditorOf?: (host: TestHost) => BpmnEditorContributions["scriptEditor"];
        /** A real flush of the page's pending edits, instead of one that records what it serves. */
        flushesDocument?: boolean;
    } = {},
) {
    const host = createTestHost({ folders: ["/work"] });
    const calls: string[] = [];
    const servedExtensions: string[] = [];
    const scriptWriters: string[] = [];
    const flushes = new DocumentFlushService(host.store, host.notifier);
    const pendingEdits = flushesDocument
        ? new PendingEditsFlush(host.store, flushes, host.notifier, host.droppedEdits)
        : undefined;
    const contributions: BpmnEditorContributions = {
        ...recordingContributions(calls, onScriptResync, scriptWriters),
        ...(scriptEditorOf && { scriptEditor: scriptEditorOf(host) }),
        ...(servesPlugins
            ? {
                  plugins: {
                      commandHandlers: {
                          GetBpmnPluginsCommand: () => {
                              calls.push("serve plugins");
                          },
                      },
                      participant: { onResolve: () => undefined },
                  },
              }
            : {}),
        ...(showsPeers && {
            presence: {
                commandHandlers: {
                    GetBpmnFileCommand: async (_message: Command, editorId: string) => {
                        await host.store.postMessage(editorId, new PeerPresenceQuery([]));
                    },
                    EditorSelectionChangedCommand: () => undefined,
                    EditorPointerMovedCommand: () => undefined,
                },
                participant: { onResolve: () => undefined },
            },
        }),
    };
    const extensions: BpmnEditorHostExtensions =
        capabilities === "full"
            ? {
                  rendering,
                  documentSync: {
                      flushes,
                      pendingEdits: pendingEdits ?? {
                          serve: (extension, _modeler, heldEdits) =>
                              servedExtensions.push(
                                  heldEdits ? `${extension} after its held edits` : extension,
                              ),
                          flushIntoDocument: async () => ({ status: "unavailable" }),
                          release: () => undefined,
                      },
                      droppedEdits: host.droppedEdits,
                  },
                  lintingPreference: host.lintingPreference,
                  propertiesPanelState: host.propertiesPanelState,
                  undoHintAfterReopen,
              }
            : { rendering };
    const feature = new BpmnEditorFeature(
        {
            store: host.store,
            documents: host.documents,
            workspace: host.workspace,
            settings: host.settings,
            notifier: host.notifier,
            picker: host.picker,
            statusBar: host.statusBar,
            clipboard: host.clipboard,
            artifacts: new ArtifactService(host.workspace, host.settings, host.notifier),
            ...(keepsSwitches && { templatePreferences: host.templatePreferences }),
        },
        extensions,
        contributions,
    );
    return { host, feature, calls, contributions, servedExtensions, scriptWriters, pendingEdits };
}

async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("BpmnEditorFeature", () => {
    it("pins contribution command sets and signatures to their producers", () => {
        expectTypeOf<BpmnEditorContributions["navigation"]>().toEqualTypeOf<
            NavigationFeature["editorContribution"]
        >();
        expectTypeOf<BpmnEditorContributions["scriptEditor"]>().toEqualTypeOf<
            ScriptEditorFeature["editorContribution"]
        >();
        expectTypeOf<BpmnEditorContributions["codeLink"]>().toEqualTypeOf<
            CodeLinkFeature["editorContribution"]
        >();
        expectTypeOf<NonNullable<BpmnEditorContributions["presence"]>>().toEqualTypeOf<
            PresenceFeature["editorContribution"]
        >();
    });
    it("routes or explicitly ignores every BPMN editor command", () => {
        const { feature } = createFeature("full", undefined, undefined, { showsPeers: true });

        expect(routesOf(feature.router, BPMN_EDITOR_COMMAND_TYPES)).toEqual(FULL_HOST_ROUTES);
    });

    it("ignores the commands of each capability a host leaves out, with its reason", () => {
        const { feature } = createFeature("bare");

        expect(routesOf(feature.router, BPMN_EDITOR_COMMAND_TYPES)).toEqual(BARE_HOST_ROUTES);
    });

    it.each<HostCapabilities>(["full", "bare"])(
        "handles or ignores the document group as a whole on a %s host",
        (capabilities) => {
            const { feature } = createFeature(capabilities);

            const groupRoutes = DOCUMENT_SYNC_COMMAND_TYPES.map((type) =>
                feature.router.routeOf(type),
            );

            expect(groupRoutes).toEqual([groupRoutes[0], groupRoutes[0], groupRoutes[0]]);
            expect(groupRoutes[0].kind).not.toBe("unrouted");
        },
    );

    it.each<{ rendering: BpmnEditorHostExtensions["rendering"]; render: string }>([
        { rendering: "on-host-document-change", render: "documentRender" },
        { rendering: "host-driven", render: "modelerSession" },
    ])("participants run in the documented order ($rendering)", ({ rendering, render }) => {
        const { feature, contributions } = createFeature("full", rendering);
        const contributed = new Map<EditorSessionParticipant, string>([
            [contributions.navigation.participant, "navigation"],
            [contributions.definitionSearch.participant, "definitionSearch"],
            [contributions.deploymentStatus, "deploymentStatus"],
            [contributions.scriptEditor.participant, "scriptEditor"],
            [contributions.codeLink.participant, "codeLink"],
        ]);
        const label = (participant: EditorSessionParticipant): string => {
            if (contributed.has(participant)) return contributed.get(participant)!;
            if (participant instanceof DocumentRenderParticipant) return "documentRender";
            if (participant instanceof ElementTemplatesParticipant) return "elementTemplates";
            if (participant instanceof BpmnlintParticipant) return "bpmnlint";
            if (participant instanceof BpmnSettingsParticipant) return "settings";
            if (participant instanceof EngineVersionStatusBarParticipant) return "engineVersion";
            if (participant instanceof ElementIdReviewParticipant) return "elementIdReview";
            return "modelerSession";
        };

        expect(feature.participants.map(label)).toEqual([
            render,
            "navigation",
            "definitionSearch",
            "elementTemplates",
            "bpmnlint",
            "settings",
            "engineVersion",
            "deploymentStatus",
            "scriptEditor",
            "codeLink",
            "elementIdReview",
        ]);
    });

    it("adds the plugins participant last on a host that serves plugins", () => {
        const { feature, contributions } = createFeature("full", "host-driven", undefined, {
            servesPlugins: true,
        });

        expect(feature.participants.at(-1)).toBe(contributions.plugins?.participant);
    });

    it("tells a page that asks for its document about its peers after the document", async () => {
        const { host, feature, contributions } = createFeature("full", "host-driven", undefined, {
            showsPeers: true,
        });
        const editor = host.openEditor(DIAGRAM, C7_XML);

        await feature.router.dispatch(new GetBpmnFileCommand(), editor.id);

        expect(editor.posted.map(({ type }) => type)).toEqual([
            "BpmnFileQuery",
            "PeerPresenceQuery",
        ]);
        expect(feature.participants).toContain(contributions.presence?.participant);
    });

    it.each([
        { servesPlugins: true, posted: [], calls: ["serve plugins"] },
        { servesPlugins: false, posted: [[]], calls: [] },
    ])(
        "answers the plugin request with the contributed handler or with no plugins (serves plugins: $servesPlugins)",
        async ({ servesPlugins, posted, calls: expectedCalls }) => {
            const { host, feature, calls } = createFeature("full", "host-driven", undefined, {
                servesPlugins,
            });
            const editor = host.openEditor(DIAGRAM, C7_XML);

            await feature.router.dispatch(new RecordedCommand("GetBpmnPluginsCommand"), editor.id);

            expect(
                editor
                    .postedOfType<BpmnPluginsQuery>("BpmnPluginsQuery")
                    .map(({ plugins }) => plugins),
            ).toEqual(posted);
            expect(calls).toEqual(expectedCalls);
        },
    );

    it.each<{ rendering: BpmnEditorHostExtensions["rendering"]; renders: number }>([
        { rendering: "on-host-document-change", renders: 1 },
        { rendering: "host-driven", renders: 0 },
    ])(
        "re-renders on a host document change only when it owns rendering ($rendering)",
        async ({ rendering, renders }) => {
            const { host, feature } = createFeature("full", rendering);
            const editor = await host.openSession(DIAGRAM, [...feature.participants], {
                content: C7_XML,
                router: feature.router,
            });

            editor.changeDocument(C7_XML);
            await settle();

            expect(editor.postedOfType("BpmnFileQuery")).toHaveLength(renders);
        },
    );

    it.each<{ rendering: BpmnEditorHostExtensions["rendering"]; renderedRevision: number }>([
        { rendering: "on-host-document-change", renderedRevision: 1 },
        { rendering: "host-driven", renderedRevision: 0 },
    ])(
        "shows content the core wrote into an open editor once ($rendering)",
        async ({ rendering, renderedRevision }) => {
            const { host, feature } = createFeature("full", rendering);
            const editor = await host.openSession(DIAGRAM, [...feature.participants], {
                content: C7_XML,
                router: feature.router,
            });
            const migratedXml = C7_XML.replace("7.22.0", "7.23.0");

            await host.documents.write(editor.id, migratedXml);
            await feature.renderCoreWrite(editor.id);
            await settle();

            expect(
                editor
                    .postedOfType<BpmnFileQuery>("BpmnFileQuery")
                    .map(({ content, documentRevision }) => ({ content, documentRevision })),
            ).toEqual([{ content: migratedXml, documentRevision: renderedRevision }]);
        },
    );

    it("tells the user of a sync made against a revision an outside change replaced", async () => {
        vi.useFakeTimers();
        try {
            const { host, feature } = createFeature("full", "on-host-document-change");
            const editor = await host.openSession(DIAGRAM, [...feature.participants], {
                content: C7_XML,
                router: feature.router,
            });
            const outside = C7_XML.replace("7.22.0", "7.23.0");
            editor.changeDocument(outside);

            editor.receive(new SyncDocumentCommand(C7_XML.replace("7.22.0", "7.21.0"), 0));
            await vi.advanceTimersByTimeAsync(0);
            await host.store.waitForEditorQueue(editor.id);
            await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);

            expect(editor.content).toBe(outside);
            expect(host.actionNotifier.notices.map((notice) => notice.message)).toEqual([
                "Your last edit in order.bpmn was discarded: the file changed at the same time, and the editor now shows the file's content.",
            ]);
        } finally {
            vi.useRealTimers();
        }
    });

    describe("an edit the page lost", () => {
        const RENAME_WARNING =
            'Dropped "Ship it" typed into the label of Task_1: the re-imported diagram changed that label';
        const STOPPED_WARNING =
            'Stopped the "shape.move" command after it failed: no parent. What it changed before the failure stays in the diagram and is saved with the next edit';

        /** The page's warning as it arrives: IntelliJ's path is JSON, so no class instance reaches the core. */
        function onTheWire(message: string, lostEdit?: unknown): LogWarningCommand {
            return JSON.parse(
                JSON.stringify(
                    new LogWarningCommand(message, undefined, {
                        lostEdit: lostEdit as PageEditLoss | undefined,
                    }),
                ),
            ) as LogWarningCommand;
        }

        async function noticesFor(message: LogWarningCommand) {
            vi.useFakeTimers();
            try {
                const { host, feature } = createFeature("full", "on-host-document-change");
                const editor = await host.openSession(DIAGRAM, [...feature.participants], {
                    content: C7_XML,
                    router: feature.router,
                });
                editor.receive(message);
                await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);
                return {
                    notices: host.actionNotifier.notices.map((notice) => notice.message),
                    logged: host.notifier.logged("warning"),
                };
            } finally {
                vi.useRealTimers();
            }
        }

        it("tells the user of a label the page lost to an outside rename, naming the element", async () => {
            const { notices, logged } = await noticesFor(
                onTheWire(RENAME_WARNING, {
                    edit: "labelEdit",
                    reason: "outsideChange",
                    elementId: "Task_1",
                    elementName: "Check order",
                    text: "Ship it",
                }),
            );

            expect(notices).toEqual([
                `Your label "Ship it" for "Check order" in order.bpmn was discarded: the file changed at the same time, and the editor now shows the file's content.`,
            ]);
            expect(logged.filter((line) => line.includes(RENAME_WARNING))).toHaveLength(1);
        });

        it("tells the user of a command the page stopped", async () => {
            const { notices } = await noticesFor(
                onTheWire(STOPPED_WARNING, {
                    edit: "command",
                    reason: "commandFailed",
                    elementId: "Task_1",
                    elementName: undefined,
                }),
            );

            expect(notices).toEqual([
                "An edit of Task_1 in order.bpmn failed and was stopped: what it changed before it failed stays in the diagram.",
            ]);
        });

        it.each([
            ["a warning without a lost edit", onTheWire("Element template rejected: bad")],
            ["a lost edit it cannot read", onTheWire(RENAME_WARNING, { edit: "paste" })],
        ])("shows no notice for %s", async (_case, message) => {
            const { notices, logged } = await noticesFor(message);

            expect(notices).toEqual([]);
            expect(logged).toHaveLength(1);
        });
    });

    it.each([
        { undoHintAfterReopen: true, told: true },
        { undoHintAfterReopen: undefined, told: false },
    ])(
        "tells the page of a reopened editor that the closed one held history (undoHintAfterReopen: $undoHintAfterReopen)",
        async ({ undoHintAfterReopen, told }) => {
            const { host, feature } = createFeature("full", "on-host-document-change", undefined, {
                undoHintAfterReopen,
            });
            const open = () =>
                host.openSession(DIAGRAM, [...feature.participants], {
                    content: C7_XML,
                    router: feature.router,
                });
            const closing = await open();
            closing.receive(new SyncDocumentCommand(C7_XML.replace("7.22.0", "7.23.0"), 0));
            await host.store.waitForEditorQueue(closing.id);
            closing.dispose();

            const reopened = await open();
            reopened.receive(new GetBpmnFileCommand());
            await host.store.waitForEditorQueue(reopened.id);
            await settle();

            expect(
                reopened
                    .postedOfType<BpmnFileQuery>("BpmnFileQuery")
                    .map((query) => query.reopenedWithoutHistory),
            ).toEqual([told]);
        },
    );

    it("reports no error when the editor closed between the core's write and its render", async () => {
        const { host, feature } = createFeature("full", "host-driven");
        const editor = await host.openSession(DIAGRAM, [...feature.participants], {
            content: C7_XML,
            router: feature.router,
        });
        await host.documents.write(editor.id, C7_XML.replace("7.22.0", "7.23.0"));
        const rendersBeforeClose = editor.postedOfType("BpmnFileQuery").length;

        editor.dispose();
        await feature.renderCoreWrite(editor.id);
        await settle();

        expect(host.notifier.errors).toEqual([]);
        expect(editor.postedOfType("BpmnFileQuery")).toHaveLength(rendersBeforeClose);
    });

    it("runs each contributed handler for its command", async () => {
        const { host, feature, calls } = createFeature("full");
        const editor = host.openEditor(DIAGRAM, C7_XML);

        for (const type of [
            "NavigateToReferencedModelCommand",
            "GetFormReferenceStatusCommand",
            "GetFormPreviewCommand",
            "SearchWorkspaceDefinitionsCommand",
            "OpenScriptEditorCommand",
            "OpenScriptEditorsCommand",
            "UpdateScriptSourceCommand",
            "UpdateScriptVariablesCommand",
            "NavigateToImplementationCommand",
            "SyncActivitiesCommand",
        ] as const) {
            await feature.router.dispatch(new RecordedCommand(type), editor.id);
        }

        expect(calls).toEqual([
            "navigate to model",
            "form reference status",
            "form preview",
            "search definitions",
            "open script",
            "open scripts",
            "update script source",
            "update script variables",
            "navigate to implementation",
            "sync activities",
        ]);
    });

    it("tells the script editor of a booted page first, and broadcasts the settings before it resyncs", async () => {
        const opened: FakeEditorHandle[] = [];
        const settingsQueriesAtResync: number[] = [];
        const { host, feature, calls } = createFeature("full", "host-driven", () => {
            settingsQueriesAtResync.push(opened[0].postedOfType("BpmnModelerSettingQuery").length);
        });
        const editor = host.openEditor(DIAGRAM, C7_XML);
        opened.push(editor);

        await feature.router.dispatch(new GetBpmnModelerSettingCommand(), editor.id);

        expect(calls).toEqual(["script page booted", "resync scripts"]);
        expect(settingsQueriesAtResync).toEqual([1]);
    });

    it("tells the store and the script editor of an import", async () => {
        const { host, feature, calls } = createFeature("full");
        const editor = host.openEditor(DIAGRAM, C7_XML);
        const session = host.store.captureEditorSession(editor.id)!;
        host.store.markHostDocumentUpdated(editor.id);
        host.store.coreHandledEdit(editor.id, session);

        await feature.router.dispatch(new DocumentImportedCommand(1, 1200), editor.id);

        expect(calls).toEqual(["script page imported"]);
        expect(await host.pageTakesEdit(editor.id)).toBe(true);
    });

    it("stores a changed linting choice without pushing the lint state again", async () => {
        const { host, feature } = createFeature("full");
        const editor = host.openEditor(DIAGRAM, C7_XML);

        await feature.router.dispatch(new SetLintingEnabledCommand(false), editor.id);

        expect(host.lintingPreference.storedChoices).toEqual([false]);
        expect(editor.posted).toEqual([]);
    });

    it("pushes the lint state again when the page asks for the choice already stored", async () => {
        const { host, feature } = createFeature("full");
        const editor = host.openEditor(DIAGRAM, C7_XML);

        await feature.router.dispatch(new SetLintingEnabledCommand(true), editor.id);

        expect(host.lintingPreference.storedChoices).toEqual([]);
        expect(editor.postedOfType("BpmnlintInPageQuery")).toHaveLength(1);
    });

    it("compares the page's choice with the one the host stored", async () => {
        const { host, feature } = createFeature("full");
        host.settings.values.lintingEnabled = false;
        const editor = host.openEditor(DIAGRAM, C7_XML);

        await feature.router.dispatch(new SetLintingEnabledCommand(false), editor.id);
        await feature.router.dispatch(new SetLintingEnabledCommand(true), editor.id);

        expect(host.lintingPreference.storedChoices).toEqual([true]);
        expect(editor.postedOfType("BpmnLintDisabledQuery")).toHaveLength(1);
    });

    it("does not store a choice again once the host reads it back", async () => {
        const { host, feature } = createFeature("full");
        const editor = host.openEditor(DIAGRAM, C7_XML);

        await feature.router.dispatch(new SetLintingEnabledCommand(false), editor.id);
        await feature.router.dispatch(new SetLintingEnabledCommand(false), editor.id);

        expect(host.lintingPreference.storedChoices).toEqual([false]);
        expect(editor.postedOfType("BpmnLintDisabledQuery")).toHaveLength(1);
    });

    it.each<{ capabilities: HostCapabilities; stored: boolean; visible: boolean }>([
        { capabilities: "full", stored: false, visible: false },
        { capabilities: "bare", stored: false, visible: true },
    ])(
        "answers the panel state from the host's store, or visible without one ($capabilities)",
        async ({ capabilities, stored, visible }) => {
            const { host, feature } = createFeature(capabilities);
            host.propertiesPanelState.visible = stored;
            const editor = host.openEditor(DIAGRAM, C7_XML);

            await feature.router.dispatch(new GetPropertiesPanelStateCommand(), editor.id);

            expect(editor.postedOfType("PropertiesPanelStateQuery")).toEqual([
                expect.objectContaining({ visible }),
            ]);
        },
    );

    it.each<{ capabilities: HostCapabilities; served: string[] }>([
        { capabilities: "full", served: [".bpmn after its held edits"] },
        { capabilities: "bare", served: [] },
    ])(
        "serves pending-edit flushes, which drain the script tabs first, only when it syncs the document ($capabilities)",
        ({ capabilities, served }) => {
            const { servedExtensions } = createFeature(capabilities);

            expect(servedExtensions).toEqual(served);
        },
    );

    it.each<{
        capabilities: HostCapabilities;
        rendering: BpmnEditorHostExtensions["rendering"];
        served: string[];
    }>([
        { capabilities: "full", rendering: "on-host-document-change", served: ["served"] },
        { capabilities: "full", rendering: "host-driven", served: [] },
        { capabilities: "bare", rendering: "on-host-document-change", served: [] },
    ])(
        "hands the script tabs its writer only where the core counts the revisions ($capabilities, $rendering)",
        ({ capabilities, rendering, served }) => {
            const { scriptWriters } = createFeature(capabilities, rendering);

            expect(scriptWriters).toEqual(served);
        },
    );

    it("tags a forwarded webview log line with the diagram's file name", async () => {
        const { host, feature } = createFeature("full");
        const editor = host.openEditor(DIAGRAM, C7_XML);

        await feature.router.dispatch(new LogWarningCommand("slow render"), editor.id);
        await feature.router.dispatch(new LogWarningCommand("late reply"), "file:///gone.bpmn");

        expect(host.notifier.logged("warning")).toEqual([
            "[webview:order.bpmn] slow render",
            "[webview] late reply",
        ]);
    });

    it.each<{ capabilities: HostCapabilities; stored: boolean; visible: boolean }>([
        { capabilities: "full", stored: false, visible: false },
        { capabilities: "bare", stored: false, visible: true },
    ])(
        "opens a new editor's panel as the host stored it, or visible without a store ($capabilities)",
        ({ capabilities, stored, visible }) => {
            const { host, feature } = createFeature(capabilities);
            host.propertiesPanelState.visible = stored;

            expect(feature.initialPanelVisible()).toBe(visible);
        },
    );

    it("sends an open editor the templates a switch change hides, until disposed", async () => {
        const { host, feature } = createFeature("full", "host-driven", undefined, {
            keepsSwitches: true,
        });
        const mailOff = { source: "configFolder:work/.camunda", templateId: "mail" };
        await host.workspace.writeFile(
            "/work/.camunda/element-templates/mail.json",
            JSON.stringify({ id: "mail", name: "Mail" }),
        );
        const editor = host.openEditor(DIAGRAM, C7_XML);
        await feature.templates.setElementTemplates(editor.id);

        await host.templatePreferences.change(templatePreferenceChange("project", [mailOff], []));
        await settle();
        feature.dispose();
        await host.templatePreferences.change(templatePreferenceChange("project", [], [mailOff]));
        await settle();

        expect(
            editor
                .postedOfType<HiddenElementTemplatesQuery>("HiddenElementTemplatesQuery")
                .map((query) => query.hiddenTemplates),
        ).toEqual([[{ id: "mail" }]]);
    });

    it("drops a pending template refresh once disposed", async () => {
        vi.useFakeTimers();
        try {
            const { host, feature } = createFeature("full");
            const editor = host.openEditor(DIAGRAM, C7_XML);
            await feature.templates.setElementTemplates(editor.id);
            const loaded = editor.postedOfType("ElementTemplatesQuery").length;

            feature.templates.refreshElementTemplates(editor.id);
            feature.dispose();
            await vi.advanceTimersByTimeAsync(1_000);

            expect(editor.postedOfType("ElementTemplatesQuery")).toHaveLength(loaded);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("BpmnEditorFeature with workspace rule packages", () => {
    const TASK_FOUND_CONFIG = JSON.stringify({
        rules: { "acme/task-found": "warn" },
        // A string extension lints on the host; the missing file is only skipped.
        moddleExtensions: { acme: "./acme.json" },
    });
    const DIAGRAM_WITH_TASK = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Definitions_1">
  <bpmn:process id="Process_1"><bpmn:task id="Task_1" /></bpmn:process>
</bpmn:definitions>`;
    const PLUGIN_FILES: Record<string, string> = {
        "package.json": JSON.stringify({ name: "bpmnlint-plugin-acme", version: "1.0.0" }),
        "index.js": "module.exports = {};",
        "rules/task-found.js": `module.exports = () => ({
    check(node, reporter) {
        if (node.$type === "bpmn:Task") reporter.report(node.id, "found");
    },
});`,
    };

    let workspaceDir: string;

    beforeEach(async () => {
        workspaceDir = toWorkspacePath(
            realpathSync(await mkdtemp(join(tmpdir(), "bpmn-editor-rule-packages-"))),
        );
    });

    afterEach(async () => {
        await rm(workspaceDir, { recursive: true, force: true });
    });

    /** The package on disk for Node's require, and the same bytes in memory for the gate's port. */
    async function installAcme(packages: InMemoryInstalledPackages): Promise<string> {
        const pluginDir = `${workspaceDir}/node_modules/bpmnlint-plugin-acme`;
        for (const [relPath, content] of Object.entries(PLUGIN_FILES)) {
            const path = `${pluginDir}/${relPath}`;
            await mkdir(join(path, ".."), { recursive: true });
            await writeFile(path, content);
            packages.writeFile(path, content);
        }
        return pluginDir;
    }

    async function lintWithAcmeInstalled({
        wiresRulePackages,
        allows = true,
        review,
        trusted = true,
        allowedBefore = false,
        wiresTrust = true,
    }: {
        wiresRulePackages: boolean;
        allows?: boolean;
        review?: ScriptedReview;
        trusted?: boolean;
        allowedBefore?: boolean;
        /** False: the fake's trust still changes, reaching nothing. */
        wiresTrust?: boolean;
    }) {
        const configPath = `${workspaceDir}/.bpmnlintrc`;
        const diagramPath = `${workspaceDir}/order.bpmn`;
        const packages = new InMemoryInstalledPackages();
        const pluginDir = await installAcme(packages);
        const host = createTestHost({
            folders: [workspaceDir],
            files: { [configPath]: TASK_FOUND_CONFIG },
            noticeAnswers: { [RULE_PACKAGE_APPROVAL_NOTICE_ID]: "review" },
            promptAnswers: allows ? { [RULE_PACKAGE_APPROVAL_PROMPT_ID]: [pluginDir] } : {},
        });
        host.workspaceTrust.setTrusted(trusted);
        if (allowedBefore) {
            host.pluginApprovals.approvals = [
                allowanceRowOf(host.allowances.allowanceAt("rulePackage", pluginDir)),
            ];
        }
        const feature = new BpmnEditorFeature(
            {
                ...host,
                artifacts: new ArtifactService(host.workspace, host.settings, host.notifier),
                ...(wiresRulePackages
                    ? {
                          rulePackages: {
                              approvals: host.pluginApprovals,
                              installedPackages: packages,
                              allowances: host.allowances,
                              contentRows: host.contentRows,
                              actionNotifier: host.actionNotifier,
                              questions: new QuestionQueue(),
                              ...(wiresTrust ? { workspaceTrust: host.workspaceTrust } : {}),
                              ...(review === undefined ? {} : { review }),
                          },
                      }
                    : {}),
            },
            { rendering: "host-driven" },
            recordingContributions([], () => undefined),
        );
        const editor = host.openEditor(diagramPath, DIAGRAM_WITH_TASK, { focused: true });

        await feature.lintConfig.setBpmnlintConfig(editor.id);
        await feature.lintConfig.whenApprovalSettled();

        return { host, feature, editor, pluginDir, results: lintedRules(editor) };
    }

    function lintedRules(editor: FakeEditorHandle): string[][] {
        return editor
            .postedOfType<BpmnlintResultsQuery>("BpmnlintResultsQuery")
            .map((query) => Object.keys(query.results ?? {}));
    }

    it("asks about a rule package that skipped rules, and lints with it once allowed", async () => {
        const { host, pluginDir, results } = await lintWithAcmeInstalled({
            wiresRulePackages: true,
        });

        expect(host.actionNotifier.notices.map(({ id }) => id)).toEqual([
            RULE_PACKAGE_APPROVAL_NOTICE_ID,
        ]);
        expect(host.pluginApprovals.approvals).toEqual([
            allowanceRowOf(host.allowances.allowanceAt("rulePackage", pluginDir)),
        ]);
        expect(results).toEqual([[], ["acme/task-found"]]);
    });

    it("takes Review… to the review the host passes, which can leave the package to a view", async () => {
        const review = new ScriptedReview({ [RULE_PACKAGE_APPROVAL_PROMPT_ID]: "leftForView" });
        const { host, pluginDir, results } = await lintWithAcmeInstalled({
            wiresRulePackages: true,
            review,
        });

        expect(review.requests.map(({ artifactIds }) => artifactIds)).toEqual([[pluginDir]]);
        expect(host.picker.prompts).toEqual([]);
        expect(host.pluginApprovals.approvals).toEqual([]);
        expect(results).toEqual([[]]);
    });

    it("lists for the add-on catalog the lint config it read and the package the gate reported", async () => {
        const { feature, pluginDir } = await lintWithAcmeInstalled({ wiresRulePackages: true });

        expect(feature.rulePackageInventory?.lintConfigDirs()).toEqual([workspaceDir]);
        expect(feature.rulePackageInventory?.seenPackageIds()).toEqual([pluginDir]);
    });

    it("lints the open editors again when a view revokes an allowed package, and asks no notice", async () => {
        const { host, feature, editor, pluginDir } = await lintWithAcmeInstalled({
            wiresRulePackages: true,
        });
        const plugins = new BpmnPluginsFeature({
            ...host,
            artifacts: new ArtifactService(host.workspace, host.settings, host.notifier),
            approvals: host.pluginApprovals,
            cacheRoot: "/storage/bpmn-plugins",
            hasher: { sha256: (text) => createHash("sha256").update(text).digest("hex") },
            questions: new QuestionQueue(),
        });
        const addOns = new AddOnsFeature({
            workspace: host.workspace,
            settings: host.settings,
            notifier: host.notifier,
            approvals: host.pluginApprovals,
            settingChanges: { onDidChange: () => ({ dispose: () => undefined }) },
            restart: "reloadWindow",
            plugins: plugins.inventory,
            rulePackages: feature.rulePackageInventory,
            contentRows: host.contentRows,
        });
        const view = new RecordingAddOnView();
        view.attachTo(addOns);
        await addOns.whenSettled();
        const lints = editor.postedOfType("BpmnlintResultsQuery").length;

        await view.connection?.handle({ kind: "revoke", addOnId: `rulePackage:${pluginDir}` });
        await feature.lintConfig.whenApprovalSettled();

        expect(host.pluginApprovals.approvals).toEqual([]);
        expect(editor.postedOfType("BpmnlintResultsQuery")).toHaveLength(lints + 1);
        expect(host.actionNotifier.notices.map(({ id }) => id)).toEqual([
            RULE_PACKAGE_APPROVAL_NOTICE_ID,
        ]);
    });

    it("lists no rule package without the ports to run one", async () => {
        const { feature } = await lintWithAcmeInstalled({ wiresRulePackages: false });

        expect(feature.rulePackageInventory).toBeUndefined();
    });

    it("lets the gate report a package the user declined as declined", async () => {
        const { host, feature, editor, pluginDir } = await lintWithAcmeInstalled({
            wiresRulePackages: true,
            allows: false,
        });

        await feature.lintConfig.setBpmnlintConfig(editor.id);

        expect(feature.rulePackageInventory?.seenPackages()).toEqual([
            {
                id: pluginDir,
                name: "bpmnlint-plugin-acme",
                version: "1.0.0",
                allowance: host.allowances.allowanceAt("rulePackage", pluginDir),
                kind: "package",
                state: "declined",
                needed: true,
            },
        ]);
    });

    it.each([
        { case: "lints a diagram blocked on a package again", disposed: false, relints: 1 },
        { case: "follows no approval change once disposed", disposed: true, relints: 0 },
    ])("$case when another writer allows it", async ({ disposed, relints }) => {
        const { host, feature, editor, pluginDir, results } = await lintWithAcmeInstalled({
            wiresRulePackages: true,
            allows: false,
        });

        if (disposed) feature.dispose();
        host.pluginApprovals.storeElsewhere(
            [{ pluginId: pluginDir, contentHash: `${RULE_PACKAGE_CONTENT_HASH_PREFIX}elsewhere` }],
            { notify: true },
        );
        await feature.lintConfig.whenApprovalSettled();

        expect(editor.postedOfType("BpmnlintResultsQuery")).toHaveLength(results.length + relints);
    });

    it("stops following the approval store once disposed, so a revoke elsewhere leaves no trace", async () => {
        const { host, feature, editor, results } = await lintWithAcmeInstalled({
            wiresRulePackages: true,
        });

        feature.dispose();
        host.pluginApprovals.storeElsewhere([], { notify: true });
        await feature.lintConfig.whenApprovalSettled();

        expect(feature.rulePackageInventory?.stillLoadedAfterRevoke()).toEqual(new Set());
        expect(editor.postedOfType("BpmnlintResultsQuery")).toHaveLength(results.length);
    });

    it("runs no allowed rule package and asks about none in a workspace the user did not trust", async () => {
        const { host, results } = await lintWithAcmeInstalled({
            wiresRulePackages: true,
            trusted: false,
        });

        expect(host.actionNotifier.notices).toEqual([]);
        expect(results).toEqual([[]]);
    });

    it("lints with an allowed package where the host wires no trust", async () => {
        const { results } = await lintWithAcmeInstalled({
            wiresRulePackages: true,
            trusted: false,
            allowedBefore: true,
            wiresTrust: false,
        });

        expect(results).toEqual([["acme/task-found"]]);
    });

    it("says on the status item and in the log that the skipped rules wait for the user's trust", async () => {
        const { host } = await lintWithAcmeInstalled({
            wiresRulePackages: true,
            trusted: false,
            allowedBefore: true,
        });

        expect(host.statusBar.views.bpmnlint?.tooltip).toContain(
            "Workspace rule packages run only once you trust this project.",
        );
        expect(host.notifier.logs).toContainEqual({
            level: "warning",
            message: expect.stringContaining(
                "workspace rule packages run only once you trust this project",
            ),
        });
    });

    it("lints the open editors again with an allowed package once the user trusts the workspace", async () => {
        const { host, feature, editor } = await lintWithAcmeInstalled({
            wiresRulePackages: true,
            trusted: false,
            allowedBefore: true,
        });

        host.workspaceTrust.setTrusted(true);
        await feature.lintConfig.whenApprovalSettled();

        expect(lintedRules(editor)).toEqual([[], ["acme/task-found"]]);
        expect(host.actionNotifier.notices).toEqual([]);
    });

    it("lints the open editors again without an allowed package once the user withdraws trust", async () => {
        const { host, feature, editor } = await lintWithAcmeInstalled({
            wiresRulePackages: true,
            allowedBefore: true,
        });

        host.workspaceTrust.setTrusted(false);
        await feature.lintConfig.whenApprovalSettled();

        expect(lintedRules(editor)).toEqual([["acme/task-found"], []]);
    });

    it("runs no workspace rule package and asks nothing on a host that wires no rule package ports", async () => {
        const { host, results } = await lintWithAcmeInstalled({ wiresRulePackages: false });

        expect(host.actionNotifier.notices).toEqual([]);
        expect(results).toEqual([[]]);
    });
});

describe("BpmnEditorFeature merging a page sync that crossed an outside change", () => {
    const ORDER = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:modeler="http://camunda.org/schema/modeler/1.0" id="Definitions_Order" targetNamespace="http://bpmn.io/schema/bpmn" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.22.0">
  <bpmn:process id="Process_Order" isExecutable="true">
    <bpmn:task id="Task_Check" name="Check order" />
    <bpmn:task id="Task_Pack" name="Pack order" />
    <bpmn:task id="Task_Ship" name="Ship order" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="BPMNDiagram_Order">
    <bpmndi:BPMNPlane id="BPMNPlane_Order" bpmnElement="Process_Order">
      <bpmndi:BPMNShape id="Task_Check_di" bpmnElement="Task_Check">
        <dc:Bounds x="160" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Pack_di" bpmnElement="Task_Pack">
        <dc:Bounds x="320" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="Task_Ship_di" bpmnElement="Task_Ship">
        <dc:Bounds x="480" y="80" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>
`;
    const PATH = "/work/order.bpmn";
    const renamed = (text: string, from: string, to: string) =>
        text.replace(`name="${from}"`, `name="${to}"`);
    const movedShip = (text: string) =>
        text.replace('<dc:Bounds x="480" y="80"', '<dc:Bounds x="480" y="240"');
    const PEER = renamed(ORDER, "Check order", "Verify order");

    type Opened = Awaited<ReturnType<typeof openOrder>>;

    async function settled(): Promise<void> {
        if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
        else await settle();
    }

    async function openOrder(
        rendering: BpmnEditorHostExtensions["rendering"] = "on-host-document-change",
    ) {
        const { host, feature } = createFeature("full", rendering);
        const editor = await host.openSession(PATH, [...feature.participants], {
            content: ORDER,
            router: feature.router,
        });
        // The page asks for the file when it boots.
        await feature.bpmnService.display(editor.id);
        return { host, feature, editor };
    }

    async function outsideChange({ editor }: Opened, text: string): Promise<void> {
        editor.changeDocument(text);
        await settled();
    }

    const crossings: Array<{
        path: string;
        sync: (opened: Opened, peer: string, ours: string) => Promise<void>;
    }> = [
        {
            path: "arrives stale",
            sync: async (opened, peer, ours) => {
                await outsideChange(opened, peer);
                opened.editor.receive(new SyncDocumentCommand(ours, 0, ORDER));
                await settled();
                await opened.host.store.waitForEditorQueue(opened.editor.id);
            },
        },
        {
            path: "goes stale in the editor queue",
            sync: async (opened, peer, ours) => {
                const { host, editor } = opened;
                let release: () => void = () => undefined;
                const blocker = new Promise<void>((resolve) => (release = resolve));
                void host.store.runInEditorQueue(editor.id, () => blocker);
                editor.receive(new SyncDocumentCommand(ours, 0, ORDER));
                expect(host.store.isHostDocumentRevisionCurrent(editor.id, 0)).toBe(true);
                await outsideChange(opened, peer);
                release();
                await settled();
                await host.store.waitForEditorQueue(editor.id);
            },
        },
        {
            path: "is refused because the peer's change landed during its write",
            sync: async ({ host, editor }, peer, ours) => {
                editor.changeDuringWrite = (content) => (content === ours ? peer : undefined);
                editor.receive(new SyncDocumentCommand(ours, 0, ORDER));
                await settled();
                await host.store.waitForEditorQueue(editor.id);
            },
        },
    ];

    async function noticesAfter(opened: Opened): Promise<string[]> {
        await vi.advanceTimersByTimeAsync(NOTICE_DELAY_MS);
        return opened.host.actionNotifier.notices.map((notice) => notice.message);
    }

    async function pageSynced(opened: Opened, content: string, baseContent?: string) {
        opened.editor.receive(new SyncDocumentCommand(content, 0, baseContent));
        await settled();
        await opened.host.store.waitForEditorQueue(opened.editor.id);
    }

    /** A save's flush the page answers with `content`, exported at revision 0. */
    async function flushedAt(opened: Opened, content: string, baseContent?: string) {
        const { host, feature, editor } = opened;
        const flushes = new DocumentFlushService(host.store, host.notifier);
        const pendingEdits = new PendingEditsFlush(
            host.store,
            flushes,
            host.notifier,
            host.droppedEdits,
        );
        pendingEdits.serve(".bpmn", feature.bpmnService);
        const flushing = pendingEdits.flushIntoDocument(editor.id);
        const { token } = editor.postedOfType<FlushDocumentQuery>("FlushDocumentQuery").at(-1)!;
        flushes.handleReply(
            new DocumentFlushedCommand(token, content, "flushed", 0, baseContent),
            editor.id,
        );
        const result = await flushing;
        await settled();
        return result;
    }

    describe.each(crossings)("a sync that $path", ({ sync }) => {
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it("writes an edit of another element merged, advances the revision and shows the merged text", async () => {
            const opened = await openOrder();
            const { host, editor } = opened;

            await sync(opened, PEER, movedShip(ORDER));

            expect(editor.content).toBe(movedShip(PEER));
            expect(host.store.currentHostDocumentRevision(editor.id)).toBe(2);
            expect(
                editor
                    .postedOfType<BpmnFileQuery>("BpmnFileQuery")
                    .map(({ content, documentRevision }) => ({ content, documentRevision })),
            ).toEqual([
                { content: ORDER, documentRevision: 0 },
                { content: PEER, documentRevision: 1 },
                { content: movedShip(PEER), documentRevision: 2 },
            ]);
            expect(await noticesAfter(opened)).toEqual([]);
            expect(host.notifier.logged("warning")).toEqual([]);
        });

        it("keeps the peer's text where both changed one element, and names it to the user", async () => {
            const opened = await openOrder();
            const { host, editor } = opened;
            const peer = renamed(ORDER, "Ship order", "Post order");

            await sync(opened, peer, renamed(ORDER, "Ship order", "Send order"));

            expect(editor.content).toBe(peer);
            expect(await noticesAfter(opened)).toEqual([
                `Your last edit of "Ship order" in order.bpmn was discarded: the file changed at the same time, and the editor now shows the file's content.`,
            ]);
            expect(host.notifier.logged("warning")).toEqual([
                "order.bpmn: an edit from the editor's sync was not written: it was made against revision 0, and the document is at revision 1; it was not merged: it and the document's change touch the same lines, and the document's change was kept. It changed Task_Ship.",
            ]);
        });

        it("keeps the peer's text where the merged text would not be a valid diagram, and tells the user", async () => {
            const opened = await openOrder();
            const { host, editor } = opened;
            const flow =
                '    <bpmn:sequenceFlow id="Flow_New" sourceRef="Task_Check" targetRef="Task_Pack" />\n';
            const ours = ORDER.replace("  </bpmn:process>", `${flow}  </bpmn:process>`);
            const peer = ORDER.replace(
                '    <bpmn:task id="Task_Pack" name="Pack order" />\n',
                "",
            ).replace(/ {6}<bpmndi:BPMNShape id="Task_Pack_di"[\s\S]*?<\/bpmndi:BPMNShape>\n/, "");

            await sync(opened, peer, ours);

            expect(editor.content).toBe(peer);
            expect(await noticesAfter(opened)).toEqual([
                `Your last edit of Flow_New in order.bpmn was discarded: the file changed at the same time, and the editor now shows the file's content.`,
            ]);
            expect(host.notifier.logged("warning")).toEqual([
                expect.stringContaining(
                    "it was not merged: merged, it would not be a valid BPMN diagram,",
                ),
            ]);
        });
    });

    it("merges a save flush made against a replaced revision and confirms it", async () => {
        const opened = await openOrder();
        const { host, feature, editor } = opened;
        const flushes = new DocumentFlushService(host.store, host.notifier);
        const pendingEdits = new PendingEditsFlush(
            host.store,
            flushes,
            host.notifier,
            host.droppedEdits,
        );
        pendingEdits.serve(".bpmn", feature.bpmnService);
        await outsideChange(opened, PEER);

        const flushing = pendingEdits.flushIntoDocument(editor.id, { destructive: true });
        const { token } = editor.postedOfType<FlushDocumentQuery>("FlushDocumentQuery").at(-1)!;
        flushes.handleReply(
            new DocumentFlushedCommand(token, movedShip(ORDER), "flushed", 0, ORDER),
            editor.id,
        );

        await expect(flushing).resolves.toEqual({ status: "safe", session: editor });
        expect(editor.content).toBe(movedShip(PEER));
    });

    it("has two quick edits merged before a save that finds the peer's text waiting in the page", async () => {
        const opened = await openOrder();
        const { host, feature, editor } = opened;
        const flushes = new DocumentFlushService(host.store, host.notifier);
        const pendingEdits = new PendingEditsFlush(
            host.store,
            flushes,
            host.notifier,
            host.droppedEdits,
        );
        pendingEdits.serve(".bpmn", feature.bpmnService);
        await outsideChange(opened, PEER);
        const firstEdit = renamed(ORDER, "Pack order", "Wrap order");

        editor.receive(new SyncDocumentCommand(firstEdit, 0, ORDER));
        editor.receive(new SyncDocumentCommand(movedShip(firstEdit), 0));
        const flushing = pendingEdits.flushIntoDocument(editor.id);
        const { token } = editor.postedOfType<FlushDocumentQuery>("FlushDocumentQuery").at(-1)!;
        flushes.handleReply(
            new DocumentFlushedCommand(token, undefined, "host-updated", 0),
            editor.id,
        );
        const saved = await flushing.then(() => editor.content);

        expect(saved).toBe(movedShip(renamed(PEER, "Pack order", "Wrap order")));
    });

    describe("after a save flush the page answered at its revision", () => {
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        async function saveFlushed(opened: Opened, content: string, baseContent?: string) {
            const flushing = flushedAt(opened, content, baseContent);
            await expect(flushing).resolves.toEqual({ status: "safe", session: opened.editor });
        }

        const boxed = renamed(ORDER, "Pack order", "Box order");

        // A peer read the saved file and renamed again what the flush renamed.
        it.each([
            {
                case: "after a sync carried the import",
                synced: [boxed],
                flushed: renamed(boxed, "Ship order", "Post order"),
                flushBase: undefined,
                nextBase: undefined,
            },
            {
                case: "that carried the import, which the next sync carries again",
                synced: [],
                flushed: renamed(ORDER, "Ship order", "Post order"),
                flushBase: ORDER,
                nextBase: ORDER,
            },
        ])(
            "merges the page's next sync on the text the flush wrote, $case",
            async ({ synced, flushed, flushBase, nextBase }) => {
                const opened = await openOrder();
                const { host, editor } = opened;
                for (const content of synced) await pageSynced(opened, content, ORDER);
                await saveFlushed(opened, flushed, flushBase);
                const peer = renamed(flushed, "Post order", "Deliver order");
                await outsideChange(opened, peer);

                await pageSynced(opened, renamed(flushed, "Check order", "Verify order"), nextBase);

                expect(editor.content).toBe(renamed(peer, "Check order", "Verify order"));
                expect(await noticesAfter(opened)).toEqual([]);
                expect(host.notifier.logged("warning")).toEqual([]);
            },
        );

        // The flush applied input still in its debounce; the sync, exported before, lacks it. The
        // page posts such a sync before the flush, and one that still comes after it loses nothing.
        it.each([
            { case: "after a sync carried the import", start: boxed, base: undefined },
            { case: "before a sync carried the import", start: ORDER, base: ORDER },
        ])(
            "keeps the flushed input and every edit when a sync exported before the flush arrives after it, $case",
            async ({ start, base }) => {
                const opened = await openOrder();
                const { host, editor } = opened;
                if (base === undefined) await pageSynced(opened, start, ORDER);
                const exportedBefore = movedShip(start);
                const flushed = renamed(exportedBefore, "Check order", "Verify order");
                await saveFlushed(opened, flushed, base);
                const peer = renamed(flushed, "Ship order", "Deliver order");
                await outsideChange(opened, peer);

                await pageSynced(opened, exportedBefore, base);
                await pageSynced(opened, flushed);

                expect(editor.content).toBe(peer);
                expect(await noticesAfter(opened)).toEqual([]);
                expect(host.notifier.logged("warning")).toEqual([]);
            },
        );

        it("merges the first sync of a page reloaded at the revision its old page flushed at", async () => {
            const opened = await openOrder();
            const { host, editor } = opened;
            const flushed = renamed(ORDER, "Ship order", "Post order");
            await saveFlushed(opened, flushed, ORDER);
            host.store.reload(editor.id);
            editor.receive(new GetBpmnFileCommand());
            await settled();
            const imported = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery").at(-1)!;
            expect(imported).toMatchObject({ content: flushed, documentRevision: 0 });
            const peer = renamed(flushed, "Check order", "Verify order");
            await outsideChange(opened, peer);

            await pageSynced(opened, movedShip(flushed), flushed);

            expect(editor.content).toBe(movedShip(peer));
            expect(await noticesAfter(opened)).toEqual([]);
            expect(host.notifier.logged("warning")).toEqual([]);
        });
    });

    describe("after the host refused the write of a page edit at the page's revision, or it threw", () => {
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        const boxed = renamed(ORDER, "Pack order", "Box order");
        const posted = renamed(boxed, "Ship order", "Post order");

        async function refusing({ editor }: Opened, write: () => Promise<unknown>) {
            editor.refusesWrites = true;
            try {
                await write();
            } finally {
                editor.refusesWrites = false;
            }
        }

        // `peer` reads the file and renames Check order in it.
        const failures: Array<{
            write: string;
            steps: (opened: Opened, peer: () => Promise<void>) => Promise<void>;
        }> = [
            {
                write: "a sync the host refused",
                steps: async (opened, peer) => {
                    await pageSynced(opened, boxed, ORDER);
                    await refusing(opened, () => pageSynced(opened, posted));
                    await peer();
                },
            },
            {
                write: "the first sync after the import, which the host refused",
                steps: async (opened, peer) => {
                    await refusing(opened, () => pageSynced(opened, posted, ORDER));
                    await peer();
                },
            },
            {
                write: "a sync whose write threw",
                steps: async (opened, peer) => {
                    await pageSynced(opened, boxed, ORDER);
                    vi.spyOn(opened.editor, "writeContent").mockRejectedValueOnce(
                        new Error("The disk is full."),
                    );
                    await pageSynced(opened, posted);
                    await peer();
                },
            },
            {
                write: "a save flush the host refused",
                steps: async (opened, peer) => {
                    await pageSynced(opened, boxed, ORDER);
                    await refusing(opened, () => flushedAt(opened, posted));
                    await peer();
                },
            },
            {
                write: "a merged sync the host refused",
                steps: async (opened, peer) => {
                    await pageSynced(opened, boxed, ORDER);
                    await peer();
                    await refusing(opened, () => pageSynced(opened, posted));
                },
            },
        ];

        describe.each(failures)("$write", ({ steps }) => {
            it.each([
                { next: "an edit of another element", edit: movedShip },
                {
                    next: "a retry of the same element",
                    edit: (text: string) => renamed(text, "Post order", "Mail order"),
                },
            ])(
                "merges the page's next sync with the edit the write failed with, for $next",
                async ({ edit }) => {
                    const opened = await openOrder();
                    const { editor } = opened;
                    await steps(opened, () =>
                        outsideChange(
                            opened,
                            renamed(editor.content, "Check order", "Verify order"),
                        ),
                    );
                    const peer = editor.content;
                    expect(peer).not.toContain("Post order");
                    const noticesBefore = await noticesAfter(opened);

                    await pageSynced(opened, edit(posted));

                    expect(editor.content).toBe(
                        edit(
                            renamed(
                                renamed(peer, "Pack order", "Box order"),
                                "Ship order",
                                "Post order",
                            ),
                        ),
                    );
                    expect(await noticesAfter(opened)).toEqual(noticesBefore);
                },
            );
        });
    });

    it("answers a stale sync stale on a host that owns the revision, though it carries its base", async () => {
        const opened = await openOrder("host-driven");
        const { host, feature, editor } = opened;
        editor.changeDocument(PEER);
        host.store.setHostDocumentRevision(editor.id, 1);
        await feature.bpmnService.display(editor.id);
        const posted = editor.postedOfType("BpmnFileQuery").length;

        editor.receive(new SyncDocumentCommand(movedShip(ORDER), 0, ORDER));
        await settled();
        await host.store.waitForEditorQueue(editor.id);

        expect(editor.content).toBe(PEER);
        expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
        expect(editor.postedOfType("BpmnFileQuery")).toHaveLength(posted);
    });

    it("drops a sync the host refused while it moved the revision, on a host that owns the revision", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        try {
            const opened = await openOrder("host-driven");
            const { host, editor } = opened;
            editor.changeDuringWrite = () => {
                host.store.setHostDocumentRevision(editor.id, 1);
                return PEER;
            };

            editor.receive(new SyncDocumentCommand(movedShip(ORDER), 0));
            await settled();
            await host.store.waitForEditorQueue(editor.id);

            expect(editor.content).toBe(PEER);
            expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
            expect(await noticesAfter(opened)).toEqual([
                `Your last edit in order.bpmn was discarded: the file changed at the same time, and the editor now shows the file's content.`,
            ]);
        } finally {
            vi.useRealTimers();
        }
    });

    // The page imports the outside change at the hidden cadence, so it may not show it yet.
    it("does not say the editor shows the file's content when its page is kept hidden", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        try {
            const opened = await openOrder();
            const { host, editor } = opened;
            editor.hidePage({ keep: true });
            await outsideChange(opened, renamed(ORDER, "Ship order", "Post order"));

            editor.receive(
                new SyncDocumentCommand(renamed(ORDER, "Ship order", "Send order"), 0, ORDER),
            );
            await settled();
            await host.store.waitForEditorQueue(editor.id);

            expect(await noticesAfter(opened)).toEqual([
                `Your last edit of "Ship order" in order.bpmn was discarded: the file changed at the same time.`,
            ]);
        } finally {
            vi.useRealTimers();
        }
    });

    describe("with a script tab typed into while its page is hidden", () => {
        const SHIP_TASK = '<bpmn:task id="Task_Ship" name="Ship order" />';
        const scripted = (script: string) =>
            ORDER.replace(
                SHIP_TASK,
                `<bpmn:scriptTask id="Task_Ship" name="Ship order" scriptFormat="groovy">
      <bpmn:script>${script}</bpmn:script>
    </bpmn:scriptTask>`,
            );
        const SCRIPT_DIR = "/work/.camunda/tmp/scripting";

        beforeEach(() => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        /**
         * The page as far as it matters here: it imports what it is sent, sends
         * the imported text with its first sync after an import, and syncs each
         * script edit at the revision it last imported. An import that changes
         * the script of a tab it was told is open reports the new script at the
         * imported revision, as its script source watcher does. A page booted later reads only what
         * is posted after it. Given `importMs`, it reports each import as
         * taking that long and answers a flush.
         */
        function pageOf(
            editor: FakeEditorHandle,
            { bootedAt = 0, importMs }: { bootedAt?: number; importMs?: number } = {},
        ) {
            let read = bootedAt;
            const takenAhead = new Set<FakeEditorHandle["posted"][number]>();
            let xml = "";
            let revision = 0;
            let base: string | undefined;
            let watched = false;
            const scriptIn = (text: string) =>
                /<bpmn:script>([^<]*)<\/bpmn:script>/.exec(text)?.[1];
            const sync = (content: string): void => {
                editor.receive(new SyncDocumentCommand(content, revision, base));
                base = undefined;
                xml = content;
            };
            const take = (message: FakeEditorHandle["posted"][number]): void => {
                if (takenAhead.has(message)) return;
                if (message instanceof BpmnFileQuery) {
                    // A page's first import is its watcher's baseline.
                    const before = xml === "" ? undefined : { script: scriptIn(xml) };
                    xml = message.content ?? "";
                    revision = message.documentRevision ?? 0;
                    base = xml;
                    if (watched && before && scriptIn(xml) !== before.script) {
                        editor.receive(
                            new UpdateScriptSourceCommand(
                                "Task_Ship",
                                "script-task",
                                undefined,
                                scriptIn(xml),
                                revision,
                            ),
                        );
                    }
                    if (importMs !== undefined) {
                        editor.receive(new DocumentImportedCommand(revision, importMs));
                    }
                } else if (message instanceof FlushDocumentQuery && importMs !== undefined) {
                    // Every edit went out with its sync, so nothing waits.
                    editor.receive(
                        new DocumentFlushedCommand(message.token, undefined, "clean", revision),
                    );
                } else if (message instanceof UpdateOpenScriptEditorsQuery) {
                    watched = message.openScripts.some(
                        ({ elementId }) => elementId === "Task_Ship",
                    );
                } else if (message instanceof UpdateScriptContentQuery) {
                    sync(
                        xml.replace(
                            /<bpmn:script>[^<]*<\/bpmn:script>/,
                            `<bpmn:script>${message.content}</bpmn:script>`,
                        ),
                    );
                }
            };
            return {
                takePosts(): void {
                    while (read < editor.posted.length) take(editor.posted[read++]);
                },
                /** Takes the next file posted to the page and what came before it, as a page busy until then. */
                takeNextFile(): void {
                    while (read < editor.posted.length) {
                        const message = editor.posted[read++];
                        take(message);
                        if (message instanceof BpmnFileQuery) return;
                    }
                },
                /** Imports the file posted at `revision` and skips the ones before it, as a page folding a stream. */
                foldTo(revision: number): void {
                    while (read < editor.posted.length) {
                        const message = editor.posted[read++];
                        if (!(message instanceof BpmnFileQuery)) take(message);
                        else if (message.documentRevision === revision) return take(message);
                    }
                },
                /** Takes the script edits posted to the page while its import of a file posted before them waits for its hidden window. */
                takeEditsAhead(): void {
                    for (const message of editor.posted.slice(read)) {
                        if (
                            message instanceof UpdateScriptContentQuery &&
                            !takenAhead.has(message)
                        ) {
                            take(message);
                            takenAhead.add(message);
                        }
                    }
                },
                /** An edit the user made in the page. */
                sync,
            };
        }

        async function openWithScriptTab({
            rendering = "on-host-document-change",
            importMs,
        }: { rendering?: BpmnEditorHostExtensions["rendering"]; importMs?: number } = {}) {
            let scripts:
                { feature: ScriptEditorFeature; editor: RecordingScriptEditor } | undefined;
            const { host, feature, pendingEdits } = createFeature("full", rendering, undefined, {
                flushesDocument: true,
                scriptEditorOf: (testHost) => {
                    const scriptFiles = new ScriptFileStore(
                        testHost.store,
                        testHost.workspace,
                        testHost.settings,
                        new ArtifactService(testHost.workspace, testHost.settings),
                        testHost.notifier,
                        "/tmp",
                        (path) => path,
                    );
                    const scriptEditor = new RecordingScriptEditor(scriptFiles);
                    const scriptFeature = new ScriptEditorFeature({
                        store: testHost.store,
                        scriptEditor,
                        picker: testHost.picker,
                        variables: new ScriptVariableStore(),
                        scriptFiles,
                        notifier: testHost.notifier,
                    });
                    scripts = { feature: scriptFeature, editor: scriptEditor };
                    return scriptFeature.editorContribution;
                },
            });
            const editor = await host.openSession(PATH, [...feature.participants], {
                content: scripted("edit 0"),
                router: feature.router,
            });
            const page = pageOf(editor, { importMs });
            await feature.bpmnService.display(editor.id);
            page.takePosts();
            await scripts!.feature.scriptTabs.open(editor.id, {
                elementId: "Task_Ship",
                kind: "script-task",
                listenerIndex: undefined,
                eventName: undefined,
                scriptFormat: "groovy",
                content: "edit 0",
            });
            const tabPath = `${SCRIPT_DIR}/${ScriptUri.hashEditorId(editor.id)}/Task_Ship/script-task/Task_Ship.groovy`;
            return {
                host,
                feature,
                editor,
                page,
                scriptEditor: scripts!.editor,
                tabPath,
                pendingEdits: pendingEdits!,
            };
        }

        async function pageSettled({
            host,
            editor,
            page,
        }: Awaited<ReturnType<typeof openWithScriptTab>>): Promise<void> {
            for (let round = 0; round < 3; round++) {
                page.takePosts();
                await settled();
                await host.store.waitForEditorQueue(editor.id);
            }
        }

        it("keeps every edit in the document while the page stays hidden after an outside change", async () => {
            const opened = await openWithScriptTab();
            const { host, editor, scriptEditor, tabPath } = opened;
            editor.hidePage({ keep: true });
            await outsideChange(opened, renamed(scripted("edit 0"), "Check order", "Verify order"));

            for (let edit = 1; edit <= 20; edit++) {
                scriptEditor.typeByUser(tabPath, `edit ${edit}`);
                await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
                await pageSettled(opened);
            }

            const expected = renamed(scripted("edit 20"), "Check order", "Verify order");
            expect(editor.content).toBe(expected);
            editor.showPage();
            await pageSettled(opened);
            expect(editor.content).toBe(expected);
            expect(editor.postedOfType<BpmnFileQuery>("BpmnFileQuery").at(-1)?.content).toBe(
                expected,
            );
            expect(await noticesAfter(opened)).toEqual([]);
            expect(host.notifier.logged("warning")).toEqual([]);
        });

        // Shown again, the page still syncs at its old revision until it imported the new one.
        it("merges each edit the page synced at its old revision while it imports the one sent on show", async () => {
            const opened = await openWithScriptTab();
            const { host, editor, page } = opened;
            editor.hidePage({ keep: true });
            for (let change = 1; change <= 20; change++) {
                await outsideChange(
                    opened,
                    renamed(scripted("edit 0"), "Check order", `Verify order ${change}`),
                );
            }

            editor.showPage();
            await settled();
            page.sync(scripted("edit 1"));
            page.sync(scripted("edit 2"));
            await settled();
            await host.store.waitForEditorQueue(editor.id);

            expect(editor.content).toBe(
                renamed(scripted("edit 2"), "Check order", "Verify order 20"),
            );
            expect(await noticesAfter(opened)).toEqual([]);
            expect(host.notifier.logged("warning")).toEqual([]);
        });

        it("merges the edit of a page hidden at a revision it synced at after an outside change", async () => {
            const opened = await openWithScriptTab();
            const { host, editor, scriptEditor, tabPath } = opened;
            await outsideChange(opened, renamed(scripted("edit 0"), "Ship order", "Post order"));
            await pageSettled(opened);
            scriptEditor.typeByUser(tabPath, "edit 1");
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
            await pageSettled(opened);

            editor.hidePage({ keep: true });
            for (let change = 1; change <= 20; change++) {
                await outsideChange(
                    opened,
                    renamed(
                        renamed(scripted("edit 1"), "Ship order", "Post order"),
                        "Check order",
                        `Verify order ${change}`,
                    ),
                );
            }
            scriptEditor.typeByUser(tabPath, "edit 2");
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
            await pageSettled(opened);

            expect(editor.content).toBe(
                renamed(
                    renamed(scripted("edit 2"), "Ship order", "Post order"),
                    "Check order",
                    "Verify order 20",
                ),
            );
            expect(await noticesAfter(opened)).toEqual([]);
            expect(host.notifier.logged("warning")).toEqual([]);
        });

        it("merges the first edit of a page kept hidden through twenty outside changes", async () => {
            const opened = await openWithScriptTab();
            const { host, editor, scriptEditor, tabPath } = opened;
            editor.hidePage({ keep: true });
            for (let change = 1; change <= 20; change++) {
                await outsideChange(
                    opened,
                    renamed(scripted("edit 0"), "Check order", `Verify order ${change}`),
                );
            }

            scriptEditor.typeByUser(tabPath, "edit 1");
            await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
            await pageSettled(opened);

            expect(editor.content).toBe(
                renamed(scripted("edit 1"), "Check order", "Verify order 20"),
            );
            expect(await noticesAfter(opened)).toEqual([]);
            expect(host.notifier.logged("warning")).toEqual([]);
        });

        describe("on a shown page whose sync of a keystroke crosses a peer's change", () => {
            const scriptIn = (xml: string) => /<bpmn:script>([^<]*)<\/bpmn:script>/.exec(xml)?.[1];
            const checkName = (xml: string) => /id="Task_Check" name="([^"]*)"/.exec(xml)?.[1];

            // The page imports the peer's text, which lacks the keystroke, before the merge that holds it.
            it("keeps the tab and a keystroke typed meanwhile while the page imports the peer's text and then the merge", async () => {
                const opened = await openWithScriptTab();
                const { host, editor, page, scriptEditor, tabPath } = opened;
                const received = vi.spyOn(editor, "receive");
                scriptEditor.typeByUser(tabPath, "mine 1");
                await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
                await host.store.waitForEditorQueue(editor.id);
                // The peer's change lands before the page's sync of the keystroke reaches the core.
                await outsideChange(
                    opened,
                    renamed(scripted("edit 0"), "Check order", "Verify order"),
                );
                scriptEditor.typeByUser(tabPath, "mine 2");

                page.takePosts();
                await settled();
                await host.store.waitForEditorQueue(editor.id);
                page.takePosts();
                await settled();
                await host.store.waitForEditorQueue(editor.id);
                const reports = received.mock.calls.flatMap(([message]) =>
                    message instanceof UpdateScriptSourceCommand ? [message.content] : [],
                );
                await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
                await pageSettled(opened);

                expect(reports).toEqual(["edit 0", "mine 1"]);
                expect(scriptEditor.contentUpdates).toEqual([]);
                expect(scriptIn(editor.content)).toBe("mine 2");
                expect(checkName(editor.content)).toBe("Verify order");
                expect(await noticesAfter(opened)).toEqual([]);
            });

            // The keystroke would sync on the peer's text, which lacks the merged one.
            it.each([
                { typed: "before the page synced", typedLate: false },
                { typed: "while the import of the merge waits", typedLate: true },
            ])(
                "keeps a keystroke typed $typed, posted while the page holds the peer's text and its import of the merge waits",
                async ({ typedLate }) => {
                    const opened = await openWithScriptTab();
                    const { host, editor, page, scriptEditor, tabPath } = opened;
                    scriptEditor.typeByUser(tabPath, "mine 1");
                    await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
                    await host.store.waitForEditorQueue(editor.id);
                    await outsideChange(
                        opened,
                        renamed(scripted("edit 0"), "Check order", "Verify order"),
                    );
                    if (!typedLate) scriptEditor.typeByUser(tabPath, "mine 2");
                    page.takePosts();
                    await settled();
                    await host.store.waitForEditorQueue(editor.id);
                    if (typedLate) scriptEditor.typeByUser(tabPath, "mine 2");
                    await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
                    page.takeEditsAhead();
                    await settled();
                    await host.store.waitForEditorQueue(editor.id);
                    await pageSettled(opened);

                    expect(scriptEditor.contentUpdates).toEqual([]);
                    expect(scriptIn(editor.content)).toBe("mine 2");
                    expect(checkName(editor.content)).toBe("Verify order");
                    expect(await noticesAfter(opened)).toEqual([]);
                },
            );
        });

        describe("on a shown page whose report of an outside change waits for the editor queue", () => {
            const scriptIn = (xml: string) => /<bpmn:script>([^<]*)<\/bpmn:script>/.exec(xml)?.[1];

            // The page takes the keystroke after it reported the outside change, and syncs it over that change.
            it("keeps the tab and the document on a keystroke the page took meanwhile", async () => {
                const opened = await openWithScriptTab();
                const { host, editor, page, scriptEditor, tabPath } = opened;
                let release = (): void => undefined;
                const blocker = new Promise<void>((resolve) => (release = resolve));
                void host.store.runInEditorQueue(editor.id, () => blocker);
                scriptEditor.typeByUser(tabPath, "mine");
                await outsideChange(opened, scripted("theirs"));
                page.takePosts();
                await settled();
                await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
                page.takePosts();
                await settled();
                release();
                await settled();
                await host.store.waitForEditorQueue(editor.id);
                await pageSettled(opened);

                expect(scriptEditor.contentUpdates).toEqual([]);
                expect(scriptIn(editor.content)).toBe("mine");
            });

            it("closes the tab on a removal the page reported before it took a keystroke", async () => {
                const opened = await openWithScriptTab();
                const { host, editor, page, scriptEditor, tabPath } = opened;
                let release = (): void => undefined;
                const blocker = new Promise<void>((resolve) => (release = resolve));
                void host.store.runInEditorQueue(editor.id, () => blocker);
                scriptEditor.typeByUser(tabPath, "mine");
                await outsideChange(opened, ORDER);
                page.takePosts();
                await settled();
                await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
                page.takePosts();
                await settled();
                release();
                await settled();
                await host.store.waitForEditorQueue(editor.id);
                await pageSettled(opened);

                expect(scriptEditor.closedTabs).toEqual([tabPath]);
            });
        });

        describe("at a revision the page imported but never synced at", () => {
            const posted = renamed(scripted("edit 0"), "Ship order", "Post order");
            const verified = (text: string, change: number) =>
                renamed(text, "Check order", `Verify order ${change}`);

            async function twentyOutsideChanges(
                opened: Awaited<ReturnType<typeof openWithScriptTab>>,
                base: string,
            ): Promise<void> {
                for (let change = 1; change <= 20; change++) {
                    await outsideChange(opened, verified(base, change));
                }
            }

            async function typeInTab(
                opened: Awaited<ReturnType<typeof openWithScriptTab>>,
                script: string,
            ): Promise<void> {
                opened.scriptEditor.typeByUser(opened.tabPath, script);
                await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
                await pageSettled(opened);
            }

            it("merges the edit of a page that imported an outside change while shown, then was kept hidden", async () => {
                const opened = await openWithScriptTab();
                const { host, editor } = opened;
                await outsideChange(opened, posted);
                await pageSettled(opened);

                editor.hidePage({ keep: true });
                await twentyOutsideChanges(opened, posted);
                await typeInTab(opened, "edit 1");

                expect(editor.content).toBe(
                    verified(renamed(scripted("edit 1"), "Ship order", "Post order"), 20),
                );
                expect(await noticesAfter(opened)).toEqual([]);
                expect(host.notifier.logged("warning")).toEqual([]);
            });

            it("merges the first edit of a reloaded page kept hidden after it imported the document", async () => {
                const opened = await openWithScriptTab();
                const { host, editor } = opened;
                await typeInTab(opened, "edit 1");
                const outside = renamed(scripted("edit 1"), "Ship order", "Post order");
                await outsideChange(opened, outside);

                host.store.reload(editor.id);
                const reloaded = {
                    ...opened,
                    page: pageOf(editor, { bootedAt: editor.posted.length }),
                };
                editor.receive(new GetBpmnFileCommand());
                await pageSettled(reloaded);
                editor.hidePage({ keep: true });
                await twentyOutsideChanges(reloaded, outside);
                await typeInTab(reloaded, "edit 2");

                expect(editor.content).toBe(
                    verified(renamed(scripted("edit 2"), "Ship order", "Post order"), 20),
                );
                expect(await noticesAfter(opened)).toEqual([]);
                expect(host.notifier.logged("warning")).toEqual([]);
            });

            async function pageEdited(
                opened: Awaited<ReturnType<typeof openWithScriptTab>>,
                content: string,
            ): Promise<void> {
                opened.page.sync(content);
                await settled();
                await opened.host.store.waitForEditorQueue(opened.editor.id);
            }

            const padded = (text: string, length: number) =>
                text.replace(
                    "</bpmn:definitions>",
                    `<!--${"x".repeat(length)}-->\n</bpmn:definitions>`,
                );

            it("merges an edit made at the file the page imported while seventeen more were sent to it", async () => {
                const opened = await openWithScriptTab();
                const { host, editor, page } = opened;
                await outsideChange(opened, posted);
                page.takeNextFile();
                for (let change = 1; change <= 17; change++) {
                    await outsideChange(opened, verified(posted, change));
                }

                await pageEdited(opened, movedShip(posted));

                expect(editor.content).toBe(movedShip(verified(posted, 17)));
                expect(await noticesAfter(opened)).toEqual([]);
                expect(host.notifier.logged("warning")).toEqual([]);
            });

            it("merges an edit made at a file the page imports only after sixteen more were sent", async () => {
                const opened = await openWithScriptTab();
                const { editor, page } = opened;
                await outsideChange(opened, posted);
                for (let change = 1; change <= 16; change++) {
                    await outsideChange(opened, verified(posted, change));
                }
                page.takeNextFile();

                await pageEdited(opened, movedShip(posted));

                expect(await noticesAfter(opened)).toEqual([]);
                expect(editor.content).toBe(movedShip(verified(posted, 16)));
            });

            it("merges an edit made at a file near the old 8 Mi limit the page imports after a newer one was sent", async () => {
                const opened = await openWithScriptTab();
                const { editor, page } = opened;
                const first = padded(posted, 4_300_000);
                await outsideChange(opened, first);
                page.takeNextFile();
                const second = renamed(first, "Pack order", "Wrap order");
                await outsideChange(opened, second);
                await outsideChange(opened, verified(second, 1));
                page.takeNextFile();

                await pageEdited(opened, movedShip(second));

                expect(await noticesAfter(opened)).toEqual([]);
                expect(editor.content === movedShip(verified(second, 1))).toBe(true);
            });

            // A busy page imports a stream of outside changes folded to the newest text it holds.
            it("merges an edit made at the newest file a busy page folded large outside changes to", async () => {
                const opened = await openWithScriptTab();
                const { editor, page } = opened;
                const first = padded(posted, 3_000_000);
                await outsideChange(opened, first);
                page.takeNextFile();
                const boxed = renamed(first, "Pack order", "Box order");
                await pageEdited(opened, boxed);
                const second = renamed(boxed, "Check order", "Verify order");
                const third = renamed(second, "Post order", "Send order");
                const fourth = renamed(third, "Box order", "Wrap order");
                await outsideChange(opened, second);
                await outsideChange(opened, third);
                await outsideChange(opened, fourth);
                page.foldTo(3);

                await pageEdited(opened, movedShip(third));

                expect(await noticesAfter(opened)).toEqual([]);
                expect(editor.content === movedShip(fourth)).toBe(true);
            });

            // The page was busy when both files were posted, and imports each only after the outside changes.
            it("merges an edit made at each file the page imports after it was kept hidden", async () => {
                const opened = await openWithScriptTab();
                const { host, editor, page } = opened;
                const second = renamed(posted, "Pack order", "Wrap order");
                await outsideChange(opened, posted);
                await outsideChange(opened, second);
                editor.hidePage({ keep: true });
                await twentyOutsideChanges(opened, second);

                page.takeNextFile();
                page.sync(movedShip(posted));
                await pageSettled(opened);
                await typeInTab(opened, "edit 1");

                // The page holds its edit on another text than the merge, so the core writes
                // the keystroke; its writer drops the camunda namespace no element uses.
                expect(editor.content).toBe(
                    movedShip(
                        verified(
                            renamed(
                                renamed(scripted("edit 1"), "Ship order", "Post order"),
                                "Pack order",
                                "Wrap order",
                            ),
                            20,
                        ),
                    ).replace(' xmlns:camunda="http://camunda.org/schema/1.0/bpmn"', ""),
                );
                expect(await noticesAfter(opened)).toEqual([]);
                expect(host.notifier.logged("warning")).toEqual([]);
            });
        });

        describe("where no page takes the edit", () => {
            type OpenedWithTab = Awaited<ReturnType<typeof openWithScriptTab>>;
            const scriptOf = (xml: string) => /<bpmn:script>([^<]*)<\/bpmn:script>/.exec(xml)?.[1];
            const nameOf = (xml: string, id: string) =>
                new RegExp(`id="${id}" name="([^"]*)"`).exec(xml)?.[1];

            async function typeInTab(opened: OpenedWithTab, script: string): Promise<void> {
                opened.scriptEditor.typeByUser(opened.tabPath, script);
                await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
                await opened.host.store.waitForEditorQueue(opened.editor.id);
            }

            /** The page boots again and asks for its document and settings, as it does when shown. */
            async function pageBoots(opened: OpenedWithTab) {
                const { editor } = opened;
                editor.showPage();
                const page = pageOf(editor, { bootedAt: editor.posted.length });
                editor.receive(new GetBpmnFileCommand());
                editor.receive(new GetBpmnModelerSettingCommand());
                await pageSettled({ ...opened, page });
                return page;
            }

            it("writes the edit into the document and advances its revision when the page was torn down", async () => {
                const opened = await openWithScriptTab();
                const { host, editor } = opened;
                editor.hidePage({ keep: false });

                await typeInTab(opened, "edit 1");

                expect(scriptOf(editor.content)).toBe("edit 1");
                expect(nameOf(editor.content, "Task_Check")).toBe("Check order");
                expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
                expect(await noticesAfter(opened)).toEqual([]);
                expect(
                    host.notifier.logged("warning").filter((line) => line.includes("script tab")),
                ).toEqual([]);
            });

            it("shows the written script to the page once it boots, which syncs on it without a merge", async () => {
                const opened = await openWithScriptTab();
                const { host, editor } = opened;
                editor.hidePage({ keep: false });
                await typeInTab(opened, "edit 1");

                const page = await pageBoots(opened);
                const shown = editor.postedOfType<BpmnFileQuery>("BpmnFileQuery").at(-1)!;
                page.sync(renamed(shown.content!, "Pack order", "Wrap order"));
                await pageSettled({ ...opened, page });

                expect(shown.documentRevision).toBe(1);
                expect(scriptOf(shown.content!)).toBe("edit 1");
                expect(scriptOf(editor.content)).toBe("edit 1");
                expect(nameOf(editor.content, "Task_Pack")).toBe("Wrap order");
                expect(host.store.currentHostDocumentRevision(editor.id)).toBe(1);
                expect(await noticesAfter(opened)).toEqual([]);
            });

            it("keeps an outside change to the same script, shows it in the tab and says so", async () => {
                const opened = await openWithScriptTab();
                const { editor, scriptEditor, tabPath } = opened;
                editor.hidePage({ keep: false });
                await outsideChange(opened, scripted("theirs"));

                await typeInTab(opened, "mine");

                expect(scriptOf(editor.content)).toBe("theirs");
                expect(scriptEditor.contentUpdates.at(-1)).toEqual({ tabPath, content: "theirs" });
                expect(await noticesAfter(opened)).toEqual([
                    `Your edit of the script of "Ship order" in order.bpmn was not written: the file's script changed at the same time, and the script tab now shows the file's script.`,
                ]);
                await typeInTab(opened, "theirs and mine");
                expect(scriptOf(editor.content)).toBe("theirs and mine");
            });

            it("writes the edit across an outside change to another element", async () => {
                const opened = await openWithScriptTab();
                const { editor } = opened;
                editor.hidePage({ keep: false });
                await outsideChange(
                    opened,
                    renamed(scripted("edit 0"), "Check order", "Verify order"),
                );

                await typeInTab(opened, "edit 1");

                expect(scriptOf(editor.content)).toBe("edit 1");
                expect(nameOf(editor.content, "Task_Check")).toBe("Verify order");
                expect(await noticesAfter(opened)).toEqual([]);
            });

            it("writes an edit made while the page reloads, and shows it to the reloaded page", async () => {
                const opened = await openWithScriptTab();
                const { host, editor } = opened;

                host.store.reload(editor.id);
                await typeInTab(opened, "edit 1");
                await pageBoots(opened);

                expect(scriptOf(editor.content)).toBe("edit 1");
                expect(
                    scriptOf(editor.postedOfType<BpmnFileQuery>("BpmnFileQuery").at(-1)!.content!),
                ).toBe("edit 1");
                expect(editor.postedOfType("UpdateScriptContentQuery")).toEqual([]);
            });

            it("tells the user of an edit it could not write, and has it written once the page boots on a readable file", async () => {
                const opened = await openWithScriptTab();
                const { host, editor } = opened;
                host.store.reload(editor.id);
                await outsideChange(opened, scripted("edit 0").replace("</bpmn:scriptTask>", ""));

                await typeInTab(opened, "edit 1");
                const notices = await noticesAfter(opened);
                await outsideChange(opened, scripted("edit 0"));
                const page = await pageBoots(opened);
                await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
                await pageSettled({ ...opened, page });

                expect(notices).toEqual([
                    "Your edit of the script of Task_Ship in order.bpmn could not be written to the file: the script tab still shows it.",
                ]);
                expect(scriptOf(editor.content)).toBe("edit 1");
            });

            it("writes the last edit of a closed tab, then unlocks its field", async () => {
                const opened = await openWithScriptTab();
                const { editor, scriptEditor, tabPath } = opened;
                editor.hidePage({ keep: false });
                scriptEditor.typeByUser(tabPath, "last");

                await scriptEditor.closeTabByUser(tabPath);
                await pageBoots(opened);

                expect(scriptOf(editor.content)).toBe("last");
                expect(
                    editor
                        .postedOfType<UpdateOpenScriptEditorsQuery>("UpdateOpenScriptEditorsQuery")
                        .at(-1)?.openScripts,
                ).toEqual([]);
            });

            it("writes nothing where the host counts the revisions, and tells the user", async () => {
                const opened = await openWithScriptTab({ rendering: "host-driven" });
                const { host, editor } = opened;
                const before = editor.content;
                editor.hidePage({ keep: false });

                await typeInTab(opened, "edit 1");

                expect(editor.content).toBe(before);
                expect(host.notifier.logged("warning")).toEqual([
                    "order.bpmn: an edit from a script tab was not written: no editor page took it, and the core writes no script into this document; it is tried again when the page loads and before a save or deploy.",
                ]);
                expect(await noticesAfter(opened)).toEqual([
                    "Your edit of the script of Task_Ship in order.bpmn could not be written to the file: the script tab still shows it.",
                ]);
            });

            describe("on a page parked while hidden, since its imports are slow", () => {
                async function openSlowPage() {
                    const opened = await openWithScriptTab({ importMs: 1200 });
                    await pageSettled(opened);
                    return opened;
                }

                it("writes a parked page's script edits into the document, and the booted page imports them and locks the open script", async () => {
                    const opened = await openSlowPage();
                    const { host, editor } = opened;
                    editor.hidePage({ keep: true });
                    await outsideChange(
                        opened,
                        renamed(scripted("edit 0"), "Check order", "Verify order"),
                    );
                    await pageSettled(opened);
                    const parkedPage = editor.page;

                    await typeInTab(opened, "edit 1");
                    const bootedAt = editor.posted.length;
                    await pageBoots(opened);
                    const afterBoot = editor.posted.slice(bootedAt);

                    expect(parkedPage).toBe("unloaded");
                    expect(editor.parkCount).toBe(1);
                    expect(scriptOf(editor.content)).toBe("edit 1");
                    expect(nameOf(editor.content, "Task_Check")).toBe("Verify order");
                    expect(afterBoot.filter((message) => message instanceof BpmnFileQuery)).toEqual(
                        [expect.objectContaining({ content: editor.content })],
                    );
                    expect(afterBoot.map(({ type }) => type)).toContain(
                        "UpdateOpenScriptEditorsQuery",
                    );
                    expect(editor.postedOfType("UpdateScriptContentQuery")).toEqual([]);
                    expect(await noticesAfter(opened)).toEqual([]);
                    expect(host.notifier.logged("warning")).toEqual([]);
                });

                // The page would take it after it answered the flush, and go blank before it syncs it.
                it("writes an edit typed while the park flushes into the document, not into the page", async () => {
                    const opened = await openSlowPage();
                    const { editor } = opened;
                    editor.hidePage({ keep: true });
                    await outsideChange(
                        opened,
                        renamed(scripted("edit 0"), "Check order", "Verify order"),
                    );
                    const flushPending = editor
                        .postedOfType<FlushDocumentQuery>("FlushDocumentQuery")
                        .at(-1)?.destructive;

                    await typeInTab(opened, "edit 1");
                    const writtenDuringFlush = scriptOf(editor.content);
                    await pageSettled(opened);
                    await pageBoots(opened);

                    expect(flushPending).toBe(true);
                    expect(writtenDuringFlush).toBe("edit 1");
                    expect(editor.postedOfType("UpdateScriptContentQuery")).toEqual([]);
                    expect(editor.parkCount).toBe(1);
                    expect(scriptOf(editor.content)).toBe("edit 1");
                    expect(nameOf(editor.content, "Task_Check")).toBe("Verify order");
                    expect(
                        editor.postedOfType<BpmnFileQuery>("BpmnFileQuery").at(-1)?.content,
                    ).toBe(editor.content);
                    expect(await noticesAfter(opened)).toEqual([]);
                });

                // The page's import of the core's write waits for its hidden window: it would apply the edit to its older text.
                it.each(["the flush timed out", "the tab was shown meanwhile"])(
                    "writes the next tab edit into the document once the park gave up after the core wrote one (%s)",
                    async (why) => {
                        const opened = await openSlowPage();
                        const { host, editor, page } = opened;
                        editor.hidePage({ keep: true });
                        await outsideChange(
                            opened,
                            renamed(scripted("edit 0"), "Check order", "Verify order"),
                        );
                        const flush = editor
                            .postedOfType<FlushDocumentQuery>("FlushDocumentQuery")
                            .at(-1)!;
                        await typeInTab(opened, "edit 1");
                        if (why === "the flush timed out") {
                            await vi.advanceTimersByTimeAsync(PARK_FLUSH_TIMEOUT_MS);
                        } else {
                            editor.showPage();
                            editor.hidePage({ keep: true });
                            editor.receive(
                                new DocumentFlushedCommand(flush.token, undefined, "clean", 0),
                            );
                            await settled();
                        }
                        await host.store.waitForEditorQueue(editor.id);

                        await typeInTab(opened, "edit 2");
                        page.takeEditsAhead();
                        await settled();
                        await host.store.waitForEditorQueue(editor.id);

                        expect(editor.parkCount).toBe(0);
                        expect(scriptOf(editor.content)).toBe("edit 2");
                        expect(nameOf(editor.content, "Task_Check")).toBe("Verify order");
                        expect(await noticesAfter(opened)).toEqual([]);
                    },
                );

                const withScript = (xml: string, script: string) =>
                    xml.replace(
                        /<bpmn:script>[^<]*<\/bpmn:script>/,
                        `<bpmn:script>${script}</bpmn:script>`,
                    );
                const onceDuringWrite =
                    (peer: (content: string) => string) =>
                    ({ editor }: OpenedWithTab) => {
                        editor.changeDuringWrite = (content) => {
                            editor.changeDuringWrite = undefined;
                            return peer(content);
                        };
                    };
                const onceAfterWrite =
                    (peer: (content: string) => string) =>
                    ({ editor }: OpenedWithTab) => {
                        const write = editor.writeContent.bind(editor);
                        vi.spyOn(editor, "writeContent").mockImplementationOnce(async (content) => {
                            const outcome = await write(content);
                            editor.changeDocument(peer(content));
                            return outcome;
                        });
                    };
                const wrapped = (content: string) => renamed(content, "Pack order", "Wrap order");

                // The document then holds a text the hidden page never imported, whatever became of the write.
                it.each<{
                    peer: string;
                    lands: (opened: OpenedWithTab) => void;
                    written: { script: string; pack: string };
                    next: string;
                    notices: string[];
                }>([
                    {
                        peer: "of another element lands during the core's write",
                        lands: onceDuringWrite(wrapped),
                        written: { script: "edit 1", pack: "Wrap order" },
                        next: "edit 2",
                        notices: [],
                    },
                    {
                        peer: "of another element lands right after the core's write",
                        lands: onceAfterWrite(wrapped),
                        written: { script: "edit 1", pack: "Wrap order" },
                        next: "edit 2",
                        notices: [],
                    },
                    {
                        peer: "of the script lands during the core's write",
                        lands: onceDuringWrite((content) => withScript(content, "theirs")),
                        written: { script: "theirs", pack: "Pack order" },
                        next: "theirs and mine",
                        notices: [
                            `Your edit of the script of "Ship order" in order.bpmn was not written: the file's script changed at the same time, and the script tab now shows the file's script.`,
                        ],
                    },
                ])(
                    "writes the next tab edit into the document once the park gave up after a peer's edit $peer",
                    async ({ lands, written, next, notices }) => {
                        const opened = await openSlowPage();
                        const { host, editor, page } = opened;
                        editor.hidePage({ keep: true });
                        await outsideChange(
                            opened,
                            renamed(scripted("edit 0"), "Check order", "Verify order"),
                        );
                        lands(opened);
                        await typeInTab(opened, "edit 1");
                        const afterWrite = editor.content;
                        await vi.advanceTimersByTimeAsync(PARK_FLUSH_TIMEOUT_MS);
                        await host.store.waitForEditorQueue(editor.id);
                        const takesEdits = await host.pageTakesEdit(editor.id);

                        await typeInTab(opened, next);
                        page.takeEditsAhead();
                        await settled();
                        await host.store.waitForEditorQueue(editor.id);

                        expect({
                            script: scriptOf(afterWrite),
                            pack: nameOf(afterWrite, "Task_Pack"),
                        }).toEqual(written);
                        expect(takesEdits).toBe(false);
                        expect(scriptOf(editor.content)).toBe(next);
                        expect(nameOf(editor.content, "Task_Check")).toBe("Verify order");
                        expect(nameOf(editor.content, "Task_Pack")).toBe(written.pack);
                        expect(await noticesAfter(opened)).toEqual(notices);
                    },
                );

                describe("once the park gave up after the core wrote a tab edit", () => {
                    async function behindTheCore() {
                        const opened = await openSlowPage();
                        const { host, editor } = opened;
                        editor.hidePage({ keep: true });
                        await outsideChange(
                            opened,
                            renamed(scripted("edit 0"), "Check order", "Verify order"),
                        );
                        await typeInTab(opened, "edit 1");
                        await vi.advanceTimersByTimeAsync(PARK_FLUSH_TIMEOUT_MS);
                        await host.store.waitForEditorQueue(editor.id);
                        return opened;
                    }

                    const editsToPage = ({ editor }: OpenedWithTab) =>
                        editor
                            .postedOfType<UpdateScriptContentQuery>("UpdateScriptContentQuery")
                            .map(({ content }) => content);

                    it("posts the tab's edits to the page again once it reported importing the core's writes", async () => {
                        const opened = await behindTheCore();
                        const { editor } = opened;
                        await typeInTab(opened, "edit 2");
                        const whileBehind = editsToPage(opened);

                        await pageSettled(opened);
                        await typeInTab(opened, "edit 3");
                        await pageSettled(opened);

                        expect(whileBehind).toEqual([]);
                        expect(editsToPage(opened)).toEqual(["edit 3"]);
                        expect(scriptOf(editor.content)).toBe("edit 3");
                        expect(nameOf(editor.content, "Task_Check")).toBe("Verify order");
                        expect(editor.parkCount).toBe(0);
                        expect(await noticesAfter(opened)).toEqual([]);
                    });

                    // Its script source watcher reports each import's script as a change of the model.
                    it("keeps the tab as typed while the page imports the core's writes, and an edit typed meanwhile", async () => {
                        const opened = await behindTheCore();
                        const { editor, page, scriptEditor, tabPath } = opened;
                        await typeInTab(opened, "edit 2");

                        page.takeNextFile();
                        await settled();
                        scriptEditor.typeByUser(tabPath, "edit 3");
                        page.takeNextFile();
                        await settled();
                        await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
                        await pageSettled(opened);

                        expect(scriptEditor.contentUpdates).toEqual([]);
                        expect(scriptOf(editor.content)).toBe("edit 3");
                        expect(nameOf(editor.content, "Task_Check")).toBe("Verify order");
                        expect(await noticesAfter(opened)).toEqual([]);
                    });

                    // The page imports the core's writes first, which change nothing in the tab.
                    it("shows the tab an outside change of its script once the page imports it", async () => {
                        const opened = await behindTheCore();
                        const { editor, page, scriptEditor, tabPath } = opened;
                        await outsideChange(
                            opened,
                            renamed(scripted("theirs"), "Check order", "Verify order"),
                        );

                        page.takeNextFile();
                        await settled();
                        await opened.host.store.waitForEditorQueue(editor.id);
                        const shownOnOlderImport = [...scriptEditor.contentUpdates];
                        await pageSettled(opened);

                        expect(shownOnOlderImport).toEqual([]);
                        expect(scriptEditor.contentUpdates).toEqual([
                            { tabPath, content: "theirs" },
                        ]);
                        await typeInTab(opened, "theirs and mine");
                        await pageSettled(opened);
                        expect(scriptOf(editor.content)).toBe("theirs and mine");
                        expect(await noticesAfter(opened)).toEqual([]);
                    });

                    // A page folds the texts its hidden window held back and imports only the newest.
                    it("shows the tab an outside change back to the script the page held, imported in one fold past the core's write", async () => {
                        const opened = await behindTheCore();
                        const { editor, page, scriptEditor } = opened;
                        await outsideChange(
                            opened,
                            renamed(scripted("edit 0"), "Check order", "Verify order"),
                        );
                        const reverted = opened.host.store.currentHostDocumentRevision(editor.id);

                        page.foldTo(reverted);
                        await settled();
                        await opened.host.store.waitForEditorQueue(editor.id);
                        const shown = scriptEditor.contentUpdates.map(({ content }) => content);
                        await typeInTab(opened, "edit 0 and mine");
                        await pageSettled(opened);

                        expect(shown).toEqual(["edit 0"]);
                        expect(scriptOf(editor.content)).toBe("edit 0 and mine");
                        expect(nameOf(editor.content, "Task_Check")).toBe("Verify order");
                        expect(await noticesAfter(opened)).toEqual([]);
                    });

                    it("shows the tab an outside change back to the script the tab opened on, reported while the page is behind the core", async () => {
                        const opened = await openSlowPage();
                        const { host, editor, page, scriptEditor } = opened;
                        // The shown page takes the tab's edit and syncs it.
                        await typeInTab(opened, "mine 1");
                        await pageSettled(opened);
                        expect(scriptOf(editor.content)).toBe("mine 1");

                        // Hidden, a render parks the page; the host refuses the core's write of the next edit.
                        editor.hidePage({ keep: true });
                        await outsideChange(
                            opened,
                            renamed(scripted("mine 1"), "Check order", "Verify order"),
                        );
                        editor.refusesWrites = true;
                        await typeInTab(opened, "mine 2");
                        editor.refusesWrites = false;
                        const behind = !(await host.pageTakesEdit(editor.id));

                        // The file is reverted outside: the script is back to what the tab opened on.
                        await outsideChange(opened, scripted("edit 0"));
                        await vi.advanceTimersByTimeAsync(PARK_FLUSH_TIMEOUT_MS);
                        await host.store.waitForEditorQueue(editor.id);
                        page.takeNextFile();
                        await settled();
                        await host.store.waitForEditorQueue(editor.id);
                        const shownInTab = scriptEditor.contentUpdates.map(
                            ({ content }) => content,
                        );

                        await typeInTab(opened, "mine 3");
                        await pageSettled(opened);

                        expect(behind).toBe(true);
                        expect({
                            shownInTab,
                            script: scriptOf(editor.content),
                            notices: await noticesAfter(opened),
                        }).toEqual({
                            shownInTab: ["edit 0"],
                            script: "mine 3",
                            notices: expect.any(Array),
                        });
                    });
                });

                it("unlocks the field of a tab closed while the park flushes on the page the park kept since its tab was shown", async () => {
                    const opened = await openSlowPage();
                    const { editor, scriptEditor, tabPath } = opened;
                    editor.hidePage({ keep: true });
                    await outsideChange(
                        opened,
                        renamed(scripted("edit 0"), "Check order", "Verify order"),
                    );

                    await scriptEditor.closeTabByUser(tabPath);
                    editor.showPage();
                    await pageSettled(opened);

                    expect(editor.parkCount).toBe(0);
                    expect(
                        editor
                            .postedOfType<UpdateOpenScriptEditorsQuery>(
                                "UpdateOpenScriptEditorsQuery",
                            )
                            .at(-1)?.openScripts,
                    ).toEqual([]);
                });

                it("keeps importing at the hidden cadence a page whose imports are quick", async () => {
                    const opened = await openWithScriptTab({ importMs: 200 });
                    const { editor } = opened;
                    await pageSettled(opened);
                    editor.hidePage({ keep: true });

                    await outsideChange(
                        opened,
                        renamed(scripted("edit 0"), "Check order", "Verify order"),
                    );
                    await pageSettled(opened);

                    expect(editor.parkCount).toBe(0);
                    expect(editor.postedOfType<BpmnFileQuery>("BpmnFileQuery").at(-1)).toEqual(
                        expect.objectContaining({ content: editor.content, hidden: true }),
                    );
                });

                it("parks no page where the host counts the revisions", async () => {
                    const opened = await openWithScriptTab({
                        rendering: "host-driven",
                        importMs: 1200,
                    });
                    const { host, editor } = opened;
                    await pageSettled(opened);
                    editor.hidePage({ keep: true });

                    editor.changeDocument(
                        renamed(scripted("edit 0"), "Check order", "Verify order"),
                    );
                    host.store.markHostDocumentUpdated(editor.id);
                    await opened.feature.bpmnService.display(editor.id);
                    await pageSettled(opened);

                    expect(editor.parkCount).toBe(0);
                });
            });

            describe("saved within the pause after the last keystroke", () => {
                it("has the keystroke in the document before the flush returns where the page was torn down", async () => {
                    const opened = await openWithScriptTab();
                    const { editor, scriptEditor, tabPath, pendingEdits } = opened;
                    editor.hidePage({ keep: false });
                    scriptEditor.typeByUser(tabPath, "last keystroke");

                    await pendingEdits.flushIntoDocument(editor.id);

                    expect(scriptOf(editor.content)).toBe("last keystroke");
                });

                it("posts the keystroke to a shown page before it asks the page to flush", async () => {
                    const opened = await openWithScriptTab();
                    const { host, editor, page, scriptEditor, tabPath, pendingEdits } = opened;
                    const postedBefore = editor.posted.length;
                    scriptEditor.typeByUser(tabPath, "last keystroke");

                    const flushing = pendingEdits.flushIntoDocument(editor.id);
                    await settled();
                    page.takePosts();
                    const { token } = editor
                        .postedOfType<FlushDocumentQuery>("FlushDocumentQuery")
                        .at(-1)!;
                    editor.receive(new DocumentFlushedCommand(token, undefined, "clean", 0));

                    expect(await flushing).toEqual({ status: "safe", session: editor });
                    expect(editor.posted.slice(postedBefore).map(({ type }) => type)).toEqual([
                        "UpdateScriptContentQuery",
                        "FlushDocumentQuery",
                    ]);
                    expect(scriptOf(editor.content)).toBe("last keystroke");
                    expect(host.store.currentHostDocumentRevision(editor.id)).toBe(0);
                });
            });
        });
    });
});
