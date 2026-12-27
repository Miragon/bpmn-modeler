import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => import("../__fixtures__/vscodeCompositionFake"));

const injectedPorts = vi.hoisted(() => ({
    plugins: [] as BpmnPluginsHostPorts[],
    editors: [] as BpmnEditorHostPorts[],
    editorExtensions: [] as BpmnEditorHostExtensions[],
    prunes: [] as string[],
}));

// Records what the composition hands each feature, which keeps no reference to it.
vi.mock("@miragon/bpmn-modeler-core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@miragon/bpmn-modeler-core")>();
    class RecordedBpmnPluginsFeature extends core.BpmnPluginsFeature {
        constructor(ports: BpmnPluginsHostPorts) {
            super(ports);
            injectedPorts.plugins.push(ports);
            this.cache.pruneIdleCopies = async () => {
                injectedPorts.prunes.push(ports.cacheRoot);
                return { removed: 0 };
            };
        }
    }
    class RecordedBpmnEditorFeature extends core.BpmnEditorFeature {
        constructor(...args: ConstructorParameters<typeof core.BpmnEditorFeature>) {
            super(...args);
            injectedPorts.editors.push(args[0]);
            injectedPorts.editorExtensions.push(args[1]);
        }
    }
    return {
        ...core,
        BpmnPluginsFeature: RecordedBpmnPluginsFeature,
        BpmnEditorFeature: RecordedBpmnEditorFeature,
    };
});

import { ExtensionContext, Uri } from "vscode";

import {
    allowanceOf,
    allowanceRowOf,
    BPMN_VIEW_TYPE,
    BpmnDiffService,
    BpmnEditorFeature,
    BpmnEditorHostExtensions,
    BpmnEditorHostPorts,
    BpmnPluginsFeature,
    BpmnPluginsHostPorts,
    CodeLinkFeature,
    DefinitionSearchFeature,
    DiffPaneStore,
    DOCUMENT_SYNC_COMMAND_TYPES,
    EditorSessionLifecycle,
    EditorSessionParticipant,
    LOCAL_HOST,
    NavigationFeature,
    QuestionQueue,
    ScriptEditorFeature,
    ScriptFileStore,
    ScriptVariableStore,
} from "@miragon/bpmn-modeler-core";
import { FakeEditorHandle, RecordingScriptEditor } from "@miragon/bpmn-modeler-core/testing";
import {
    EditorPointerMovedCommand,
    EditorSelectionChangedCommand,
    GetBpmnFileCommand,
    PeerPresenceQuery,
} from "@miragon/bpmn-modeler-shared";

import { FakeDesignIq } from "../__fixtures__/designIqFake";
import {
    changeWindowFocus,
    installedExtensions,
    registeredCustomEditors,
    resetVscodeWindow,
    vscodeWindow,
} from "../__fixtures__/vscodeCompositionFake";
import { InMemoryMemento } from "../__fixtures__/vscodeStorage";
import { DiffController } from "../diff/adapter/in/DiffController";
import { bpmnDiffFormat } from "./diffFeature";
import { NodeInstalledPackages } from "../modeler/bpmn/adapter/out/NodeInstalledPackages";
import { VsCodeTemplatePreferenceStore } from "../modeler/bpmn/adapter/out/VsCodeTemplatePreferenceStore";
import { setContext } from "../shared/adapter/out/extensionContext";
import * as addOnsFeature from "./addOnsFeature";
import * as bpmnEditorFeature from "./bpmnEditorFeature";
import { buildSharedDeps } from "./sharedDeps";

const C7_XML =
    '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.22.0"></bpmn:definitions>';

function createExtensionContext(): ExtensionContext {
    return {
        subscriptions: [],
        globalState: new InMemoryMemento(),
        workspaceState: new InMemoryMemento(),
        globalStorageUri: Uri.file("/global-storage"),
    } as unknown as ExtensionContext;
}

/** The BPMN editor as VS Code's activation builds it, with its reviews' view reveal connected. */
function createVsCodeBpmnEditor(context = createExtensionContext()) {
    setContext(context);
    const deps = buildSharedDeps(context);
    const reviews = addOnsFeature.createViewReviews(deps);
    reviews.reveal.connect(
        { reveal: (addOnIds) => revealedRows.push(addOnIds) },
        { focus: async () => void focusedViews.push("add-ons") },
    );
    const scriptFiles = new ScriptFileStore(
        deps.editorStore,
        deps.vsWorkspace,
        deps.vsSettings,
        deps.artifactSvc,
        deps.notifier,
        "/tmp",
        (path) => path,
    );
    const diffStore = new DiffPaneStore();
    const deploymentStatus: EditorSessionParticipant = { onResolve: () => undefined };
    const features = bpmnEditorFeature.register(context, deps, {
        diffController: new DiffController(
            diffStore,
            deps.notifier,
            () => {
                throw new Error("no diff pane resolves here");
            },
            deps.preferences,
            bpmnDiffFormat(new BpmnDiffService(deps.notifier, deps.vsSettings, diffStore)),
        ),
        templateSources: { getCachedTemplateSources: () => Promise.resolve([]) },
        conflictMarkers: { onResolve: () => undefined },
        deploymentStatusParticipant: deploymentStatus,
        reviews,
        scriptEditor: new ScriptEditorFeature({
            store: deps.editorStore,
            scriptEditor: new RecordingScriptEditor(scriptFiles),
            picker: deps.picker,
            variables: new ScriptVariableStore(),
            scriptFiles,
            notifier: deps.notifier,
        }).editorContribution,
    });
    return { ...features, deps };
}

const revealedRows: (readonly string[])[] = [];
const focusedViews: string[] = [];

/** What "Review…" on a notice asks the review for one pending item. */
function reviewRequest(artifactId: string, workspaceFolders: readonly string[]) {
    return {
        prompt: {
            id: "pluginApproval",
            title: "Allow BPMN plugins from this workspace?",
            placeholder: "Check what you allow",
            items: [{ label: "Resize tasks", value: artifactId }],
        },
        artifactIds: [artifactId],
        workspaceFolders,
    };
}

describe("VS Code's BPMN editor", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        injectedPorts.plugins.splice(0);
        injectedPorts.editors.splice(0);
        injectedPorts.editorExtensions.splice(0);
        injectedPorts.prunes.splice(0);
        revealedRows.splice(0);
        focusedViews.splice(0);
        resetVscodeWindow();
    });

    it.each([
        {
            kind: "plugin",
            review: () => injectedPorts.plugins[0]?.review,
            artifactId: "/work/.camunda/plugins/resize",
        },
        {
            kind: "rule package",
            review: () => injectedPorts.editors[0]?.rulePackages?.review,
            artifactId: "/work/node_modules/bpmnlint-plugin-acme",
        },
    ])(
        "leaves Review… of a $kind inside an open folder to the Add-ons view, without a list",
        async ({ review, artifactId }) => {
            createVsCodeBpmnEditor();

            const answer = await review()?.review(reviewRequest(artifactId, ["/work"]));

            expect(answer).toEqual({ kind: "leftForView" });
            expect(focusedViews).toEqual(["add-ons"]);
            expect(revealedRows).toHaveLength(1);
            expect(revealedRows[0]).toEqual([expect.stringContaining(artifactId)]);
            expect(vscodeWindow.quickPicks).toHaveLength(0);
        },
    );

    it("lists a plugin to check when no folder is open, as the view lists only open folders", async () => {
        createVsCodeBpmnEditor();

        const answer = injectedPorts.plugins[0]?.review?.review(
            reviewRequest("/elsewhere/.camunda/plugins/resize", []),
        );
        await vi.waitFor(() => expect(vscodeWindow.quickPicks).toHaveLength(1));
        vscodeWindow.quickPicks[0].pick("Resize tasks");

        await expect(answer).resolves.toEqual({
            kind: "checked",
            ids: ["/elsewhere/.camunda/plugins/resize"],
        });
        expect(revealedRows).toEqual([]);
    });

    it("removes idle plugin copies from its cache once when the extension activates", () => {
        createVsCodeBpmnEditor();

        expect(injectedPorts.prunes).toEqual([injectedPorts.plugins[0]?.cacheRoot]);
    });

    it("asks about plugins and rule packages in one queue and keeps both in one approval list", () => {
        const { deps } = createVsCodeBpmnEditor();

        const [plugins] = injectedPorts.plugins;
        const rulePackages = injectedPorts.editors[0]?.rulePackages;
        expect(plugins?.questions).toBeInstanceOf(QuestionQueue);
        expect(rulePackages?.questions).toBe(plugins?.questions);
        expect(rulePackages?.approvals).toBe(plugins?.approvals);
        expect(rulePackages?.actionNotifier).toBe(plugins?.actionNotifier);
        expect(deps.installedPackages).toBeInstanceOf(NodeInstalledPackages);
        expect(rulePackages?.installedPackages).toBe(deps.installedPackages);
    });

    it("locates the plugins and the rule packages through one allowance locator, and both wait for one migration", () => {
        const { deps } = createVsCodeBpmnEditor();

        const [plugins] = injectedPorts.plugins;
        const rulePackages = injectedPorts.editors[0]?.rulePackages;
        expect(plugins?.allowances).toBe(deps.allowances);
        expect(rulePackages?.allowances).toBe(deps.allowances);
        expect(plugins?.contentRows).toBe(deps.contentRows);
        expect(rulePackages?.contentRows).toBe(deps.contentRows);
    });

    it("rewrites an approval pinned to content as the allowance of its plugin when the extension activates", async () => {
        const root = realpathSync(mkdtempSync(join(tmpdir(), "bpmn-migration-")));
        try {
            const pluginDir = `${root}/.camunda/plugins/resize`;
            mkdirSync(pluginDir, { recursive: true });
            const context = createExtensionContext();
            await context.globalState.update("bpmnPluginApprovals", [
                { pluginId: pluginDir, contentHash: "0123456789abcdef".repeat(4) },
            ]);

            const { deps } = createVsCodeBpmnEditor(context);
            await deps.contentRows.whenSettled();

            expect(context.globalState.get("bpmnPluginApprovals")).toEqual([
                allowanceRowOf(
                    allowanceOf("plugin", pluginDir, { kind: "noRepository" }, LOCAL_HOST),
                ),
            ]);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("reads the approvals another window stored once this window gains focus", async () => {
        const context = createExtensionContext();
        createVsCodeBpmnEditor(context);
        const approvals = injectedPorts.plugins[0]!.approvals;
        let announced = 0;
        approvals.onDidChange(() => announced++);
        const otherWindowsRow = { pluginId: "/repo/.camunda/plugins/resize", contentHash: "9f2c" };
        await context.globalState.update("bpmnPluginApprovals", [otherWindowsRow]);

        changeWindowFocus(false);
        await Promise.resolve();
        expect(announced).toBe(0);
        changeWindowFocus(true);
        await Promise.resolve();

        expect(announced).toBe(1);
        expect(approvals.read()).toEqual([otherWindowsRow]);
        for (const subscription of context.subscriptions) {
            subscription.dispose();
        }
    });

    it("hands the editor the template switches kept in this window's workspace and global state", () => {
        createVsCodeBpmnEditor();

        expect(injectedPorts.editors[0]?.templatePreferences).toBeInstanceOf(
            VsCodeTemplatePreferenceStore,
        );
    });

    it("reads the template switches another window stored once this window gains focus", async () => {
        const context = createExtensionContext();
        createVsCodeBpmnEditor(context);
        const switches = injectedPorts.editors[0]!.templatePreferences!;
        let announced = 0;
        switches.onDidChange(() => announced++);
        const acmeOff = { source: "marketplace:local:/opt/acme" };
        await context.globalState.update("bpmnTemplatePreferences", { disabled: [acmeOff] });

        changeWindowFocus(true);
        await Promise.resolve();

        expect(announced).toBe(1);
        expect(switches.read().allProjects).toEqual({ disabled: [acmeOff] });
        for (const subscription of context.subscriptions) {
            subscription.dispose();
        }
    });

    it("shows the page the agent that designIQ local records on the open file", async () => {
        const root = realpathSync(mkdtempSync(join(tmpdir(), "bpmn-presence-")));
        vi.stubEnv("DESIGNIQ_STATE_DIR", root);
        const context = createExtensionContext();
        try {
            const file = join(root, "order.bpmn");
            writeFileSync(file, "");
            const id = "agent-5f0c9b7e41d0a6c8";
            mkdirSync(join(root, "agents"));
            writeFileSync(
                join(root, "agents", `${id}.json`),
                JSON.stringify({
                    version: 1,
                    id,
                    user: { name: "AI · Claude Code", color: "#92610a", colorSlot: 0 },
                    files: [
                        {
                            root,
                            path: "order.bpmn",
                            selection: ["Task_1"],
                            expiresAt: new Date(Date.now() + 60_000).toISOString(),
                        },
                    ],
                }),
            );
            const { editor, deps } = createVsCodeBpmnEditor(context);
            const handle = new FakeEditorHandle(file, { content: C7_XML });
            deps.editorStore.register(handle);
            await new EditorSessionLifecycle(
                deps.editorStore,
                deps.notifier,
                editor.router,
                editor.participants,
            ).open(handle.id);
            handle.receive(new GetBpmnFileCommand());

            await vi.waitFor(() =>
                expect(
                    handle
                        .postedOfType<PeerPresenceQuery>("PeerPresenceQuery")
                        .at(-1)
                        ?.peers.map(({ user, canvas }) => [user.name, canvas?.selection]),
                ).toEqual([["AI · Claude Code", ["Task_1"]]]),
            );
        } finally {
            context.subscriptions.forEach((subscription) => subscription.dispose());
            vi.unstubAllEnvs();
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("takes part in the designIQ room of the open document, and starts designIQ for no file", async () => {
        const designIq = new FakeDesignIq();
        installedExtensions.set("miragon-gmbh.design-iq", designIq);
        const context = createExtensionContext();
        const { editor, deps } = createVsCodeBpmnEditor(context);
        const open = async (path: string, scheme: string) => {
            const handle = new FakeEditorHandle(path, { content: C7_XML, scheme });
            deps.editorStore.register(handle);
            await new EditorSessionLifecycle(
                deps.editorStore,
                deps.notifier,
                editor.router,
                editor.participants,
            ).open(handle.id);
            handle.receive(new GetBpmnFileCommand());
            await vi.waitFor(() =>
                expect(handle.postedOfType("PeerPresenceQuery")).not.toHaveLength(0),
            );
            return handle;
        };
        try {
            await open("/work/order.bpmn", "file");
            expect(designIq.activations).toBe(0);

            const handle = await open("/processes/order.bpmn", "designiq");
            handle.receive(new EditorSelectionChangedCommand(["Task_1"]));
            handle.receive(new EditorPointerMovedCommand({ x: 10, y: 20 }));
            const user = { name: "Ada", color: "#0e7490", colorSlot: 1, kind: "human" as const };
            designIq.room.setPeers([{ clientId: 7, user }]);

            await vi.waitFor(() =>
                expect(designIq.room.canvases()).toEqual([
                    { selection: ["Task_1"], cursor: { x: 10, y: 20 } },
                ]),
            );
            expect(
                handle.postedOfType<PeerPresenceQuery>("PeerPresenceQuery").at(-1)?.peers,
            ).toEqual([{ clientId: 7, user }]);
            handle.dispose();
            expect(designIq.room.canvases()).toEqual([]);
        } finally {
            context.subscriptions.forEach((subscription) => subscription.dispose());
            installedExtensions.clear();
        }
    });

    // The page owns the editor's undo history.
    it("keeps the page of a hidden BPMN editor alive, diff panes included", () => {
        createVsCodeBpmnEditor();

        expect(registeredCustomEditors.get(BPMN_VIEW_TYPE)?.options).toEqual({
            webviewOptions: { retainContextWhenHidden: true },
        });
    });

    it("tells a reopened BPMN editor's page that its undo history ended with the closed one", () => {
        createVsCodeBpmnEditor();

        expect(injectedPorts.editorExtensions[0]?.undoHintAfterReopen).toBe(true);
    });

    it("routes the whole document group to the core's document services", () => {
        const { router } = createVsCodeBpmnEditor().editor;

        expect(DOCUMENT_SYNC_COMMAND_TYPES.map((type) => router.routeOf(type))).toEqual([
            { kind: "handled" },
            { kind: "handled" },
            { kind: "handled" },
        ]);
    });

    it("stops the editor and its core contributions when the extension deactivates", () => {
        const stoppedFeatures = [
            BpmnEditorFeature,
            NavigationFeature,
            DefinitionSearchFeature,
            CodeLinkFeature,
            BpmnPluginsFeature,
        ].map((feature) => vi.spyOn(feature.prototype, "dispose"));
        const context = createExtensionContext();
        createVsCodeBpmnEditor(context);

        for (const subscription of context.subscriptions) {
            subscription.dispose();
        }

        for (const dispose of stoppedFeatures) {
            expect(dispose).toHaveBeenCalledTimes(1);
        }
    });
});
