import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `window.tabGroups.all` is the only vscode value `shouldResolveAsDiff` reads;
// the mutable `tabs` of the first group and `sideTabs` of the second let each
// test stage what the tabs say. `vi.hoisted` keeps them usable inside the
// (hoisted) `vi.mock` factory.
const { tabs, sideTabs, groups, parsedUri, TabInputCustom } = vi.hoisted(() => {
    interface FakeTab {
        input: unknown;
        label: string;
        isActive?: boolean;
    }
    const group = (viewColumn: number, groupTabs: FakeTab[]) => ({
        viewColumn,
        tabs: groupTabs,
        get activeTab() {
            return groupTabs.find((tab) => tab.isActive);
        },
    });
    const tabs: FakeTab[] = [];
    const sideTabs: FakeTab[] = [];
    return {
        tabs,
        sideTabs,
        groups: [group(1, tabs), group(2, sideTabs)],
        /** A vscode `Uri` stand-in for an unencoded URI string, with the three fields the controller reads. */
        parsedUri: (value: string) => ({
            scheme: value.split(":")[0],
            path: value.replace(/^[a-z]+:(\/\/[^/]*)?/, "").split(/[?#]/)[0],
            toString: () => value,
        }),
        TabInputCustom: class {
            constructor(readonly uri: { toString(): string }) {}
        },
    };
});
vi.mock("vscode", () => ({
    window: { tabGroups: { all: groups } },
    workspace: { onDidChangeConfiguration: vi.fn(), onDidChangeTextDocument: vi.fn() },
    commands: { executeCommand: vi.fn() },
    Uri: { parse: parsedUri },
    TabInputCustom,
}));

import { commands, workspace } from "vscode";

import {
    compareTabLabel,
    createDiffPaneRouter,
    DiffPaneStore,
    DiffFileExtension,
    MergeSessionStore,
    MergeViewOpener,
    mergeResultTabLabel,
    mergeTabLabel,
} from "@miragon/bpmn-modeler-core";
import {
    FakeConflictVersionsSource,
    FakeDiffPaneHandle,
    ORDER_MERGE_STAGES,
    RecordingMergeSidesView,
    RecordingNotifier,
} from "@miragon/bpmn-modeler-core/testing";
import { vsCodeModelerPreferences } from "../../../shared/adapter/out/modelerConfiguration";
import { revisionOfDocument } from "../../domain/documentRevision";
import { BootstrappableDiffPane, DiffController } from "./DiffController";

const bootstrapSpy = vi.fn();

/** Mirrors the real pane's shape, `uri` derived from the document, so the store's lookups match. */
function fakePane(
    _panel: unknown,
    document: { uri: { scheme: string; query?: string; toString(): string } },
): BootstrappableDiffPane {
    const { uri } = document;
    const revision = revisionOfDocument({ scheme: uri.scheme, query: uri.query ?? "" });
    return Object.assign(new FakeDiffPaneHandle(uri.toString(), "", revision), {
        bootstrap: bootstrapSpy,
    });
}

function uri(scheme: string, value: string) {
    return { ...parsedUri(value), scheme } as never;
}

/** A `TextDocument` stand-in: only its `uri` (path + stringification) is read. */
function fakeDoc(scheme: string, path: string, value: string) {
    return { uri: { scheme, path, toString: () => value } } as never;
}

/**
 * A `WebviewPanel` stand-in that captures the message and dispose callbacks the
 * controller registers, so tests can drive `onMessage` and the dispose directly.
 */
function fakePanel(viewColumn?: number) {
    const cbs: { message?: (m: unknown) => unknown; dispose?: () => void } = {};
    const panel = {
        viewColumn,
        webview: {
            html: "",
            onDidReceiveMessage: vi.fn((cb: (m: unknown) => unknown) => {
                cbs.message = cb;
            }),
        },
        onDidDispose: vi.fn((cb: () => void) => {
            cbs.dispose = cb;
        }),
    };
    return { panel: panel as never, cbs };
}

function createController(
    extension: DiffFileExtension = ".bpmn",
    keyboard?: ConstructorParameters<typeof DiffController>[6],
) {
    const closedDiagramDiffs: string[] = [];
    const store = new DiffPaneStore();
    store.onSessionClosed((session) => {
        closedDiagramDiffs.push(`${session.beforeUri} ↔ ${session.afterUri}`);
    });
    const diffService = {
        sendViewerFile: vi.fn().mockResolvedValue(undefined),
        markReady: vi.fn().mockResolvedValue(undefined),
        forwardViewport: vi.fn().mockResolvedValue(undefined),
        forwardCursor: vi.fn().mockResolvedValue(undefined),
        rebroadcastLanguage: vi.fn(),
        followFileChange: vi.fn().mockResolvedValue(undefined),
    };
    const notifier = new RecordingNotifier();
    const mergeSides = new RecordingMergeSidesView();
    const gitConflicts = new FakeConflictVersionsSource();
    const mergeSessions = new MergeSessionStore(store, mergeSides);
    const merge = new MergeViewOpener(gitConflicts, mergeSides, store, mergeSessions, notifier);
    const controller = new DiffController(
        store,
        notifier,
        fakePane,
        vsCodeModelerPreferences,
        {
            extension,
            createRouter: (extensions) => createDiffPaneRouter(diffService as never, extensions),
            rebroadcastLanguage: diffService.rebroadcastLanguage,
            followFileChange: diffService.followFileChange,
        },
        merge,
        keyboard,
    );
    return {
        controller,
        store,
        diffService,
        notifier,
        closedDiagramDiffs,
        merge,
        mergeSides,
        gitConflicts,
    };
}

const ORDER = "file:///repo/order.bpmn";
const MERGE_CAPTIONS = {
    current: { side: "current", role: "branch", ref: "main" },
    incoming: { side: "incoming", role: "upstream", ref: "feature" },
} as const;

/** Opens order.bpmn's diff of a commit and its parent, as the Source Control graph does: two `git:` panes. */
function openCommitDiff(controller: DiffController) {
    tabs.push({ input: undefined, label: "order.bpmn (1a2b3c4^) ↔ order.bpmn (1a2b3c4)" });
    for (const ref of ["1a2b3c4^", "1a2b3c4"]) {
        const value = `git:/repo/order.bpmn?${JSON.stringify({ path: "/repo/order.bpmn", ref })}`;
        controller.resolveDiffPane(fakePanel().panel, fakeDoc("git", "/repo/order.bpmn", value));
    }
}

/** Opens the merge view of order.bpmn and returns the pane URIs it served. */
async function openMergeView(ctx: ReturnType<typeof createController>) {
    ctx.gitConflicts.conflict("file:///repo", {
        fileUri: ORDER,
        stages: ORDER_MERGE_STAGES,
        refs: { headName: "main" },
        workingText: "<<<<<<< HEAD\n=======\n>>>>>>> feature\n",
    });
    await ctx.merge.open(ORDER);
    return ctx.mergeSides.served[0].uris;
}

const mergeDoc = (value: string) => ({ uri: parsedUri(value) }) as never;

beforeEach(() => {
    vi.clearAllMocks();
    tabs.length = 0;
    sideTabs.length = 0;
});

describe("DiffController.shouldResolveAsDiff", () => {
    it("returns false when a pane already exists for the URI (second resolve)", () => {
        const { controller, store } = createController();
        const value = "file:///repo/diagram.bpmn";
        const session = store.registerCompareFiles("git:/repo/diagram.bpmn", value);
        session.attachPane(new FakeDiffPaneHandle(value));

        expect(controller.shouldResolveAsDiff(uri("file", value))).toBe(false);
    });

    it("opens the file as an editor beside a diff tab that already shows it", () => {
        const { controller, store } = createController();
        const value = "file:///repo/diagram.bpmn";
        tabs.push({ input: undefined, label: "diagram.bpmn (Working Tree)" });
        const session = store.registerCompareFiles("git:/repo/diagram.bpmn", value);
        session.attachPane(new FakeDiffPaneHandle(value));

        expect(controller.shouldResolveAsDiff(uri("file", value))).toBe(false);
    });

    it("returns true for a pre-registered compare-files URI with no pane yet", () => {
        const { controller, store } = createController();
        const value = "file:///repo/diagram.bpmn";
        store.registerCompareFiles("git:/repo/diagram.bpmn", value);

        expect(controller.shouldResolveAsDiff(uri("file", value))).toBe(true);
    });

    it("returns true for a Git-provided scheme (git / gitfs)", () => {
        const { controller } = createController();
        expect(controller.shouldResolveAsDiff(uri("git", "git:/repo/a.bpmn"))).toBe(true);
        expect(controller.shouldResolveAsDiff(uri("gitfs", "gitfs:/repo/a.bpmn"))).toBe(true);
    });

    it("falls back to the diff-tab label heuristic for plain file URIs", () => {
        const { controller } = createController();
        const value = "file:///repo/diagram.bpmn";

        // No diff tab open → not a diff.
        expect(controller.shouldResolveAsDiff(uri("file", value))).toBe(false);

        // A label-only tab (input undefined) annotated like a diff → diff.
        tabs.push({ input: undefined, label: "diagram.bpmn (Working Tree)" });
        expect(controller.shouldResolveAsDiff(uri("file", value))).toBe(true);
    });

    it("reads the diff-tab label only for files of its own format", () => {
        const dmn = createController(".dmn").controller;
        const bpmn = createController(".bpmn").controller;
        tabs.push({ input: undefined, label: "shipping.dmn (Working Tree)" });

        expect(dmn.shouldResolveAsDiff(uri("file", "file:///repo/shipping.dmn"))).toBe(true);
        expect(bpmn.shouldResolveAsDiff(uri("file", "file:///repo/shipping.dmn"))).toBe(false);
    });

    it("resolves the file of a working tree diff as a pane when its extension is upper case", () => {
        const { controller } = createController();
        tabs.push({ input: undefined, label: "Order.BPMN (Working Tree)" });

        expect(controller.shouldResolveAsDiff(uri("file", "file:///repo/Order.BPMN"))).toBe(true);
    });

    it("opens an unrelated file as an editor while a compare tab is open", () => {
        const bpmn = createController(".bpmn").controller;
        const dmn = createController(".dmn").controller;
        tabs.push({ input: undefined, label: "a.bpmn ↔ b.bpmn" });

        expect(bpmn.shouldResolveAsDiff(uri("file", "file:///repo/c.bpmn"))).toBe(false);
        expect(dmn.shouldResolveAsDiff(uri("file", "file:///repo/shipping.dmn"))).toBe(false);
    });

    it("treats a file named on either side of a compare tab label as part of the diff", () => {
        const { controller } = createController();
        tabs.push({ input: undefined, label: "a.bpmn ↔ b.bpmn" });

        expect(controller.shouldResolveAsDiff(uri("file", "file:///repo/a.bpmn"))).toBe(true);
        expect(controller.shouldResolveAsDiff(uri("file", "file:///repo/b.bpmn"))).toBe(true);
    });

    it("opens the working file as an editor beside a diff of two commits, whose panes show other versions of it", () => {
        const { controller } = createController();
        openCommitDiff(controller);

        expect(controller.shouldResolveAsDiff(uri("file", ORDER))).toBe(false);
    });

    it("still resolves the working file as a diff pane when its working tree diff opens beside a diff of two commits", () => {
        const { controller } = createController();
        openCommitDiff(controller);
        tabs.push({ input: undefined, label: "order.bpmn (Working Tree)" });

        expect(controller.shouldResolveAsDiff(uri("file", ORDER))).toBe(true);
    });

    it("ignores tabs that carry an input (regular editors, not diffs)", () => {
        const { controller } = createController();
        const value = "file:///repo/diagram.bpmn";
        tabs.push({ input: {}, label: "diagram.bpmn (Working Tree)" });

        expect(controller.shouldResolveAsDiff(uri("file", value))).toBe(false);
    });
});

describe("DiffController on a panel in an editor's own tab", () => {
    const orderDoc = () => fakeDoc("file", "/repo/order.bpmn", ORDER);
    const editorTab = (isActive: boolean) => ({
        input: new TabInputCustom(parsedUri(ORDER)),
        label: "order.bpmn",
        isActive,
    });
    const workingTreeDiffTab = (isActive: boolean) => ({
        input: undefined,
        label: "order.bpmn (Working Tree)",
        isActive,
    });

    it("opens a restored file as an editor beside its restored diff tab, which has no pane yet", () => {
        const { controller } = createController();
        tabs.push(workingTreeDiffTab(false), editorTab(true));

        expect(controller.resolveWhenDiffPane(orderDoc(), fakePanel(1).panel)).toBe(false);
    });

    it("resolves the file as a pane of its diff when the diff's tab shows the panel, beside the file's editor", () => {
        const { controller } = createController();
        tabs.push(editorTab(false), workingTreeDiffTab(true));

        expect(controller.resolveWhenDiffPane(orderDoc(), fakePanel(1).panel)).toBe(true);
    });

    it("reads the tab of the panel's own group, not the file's editor in another group", () => {
        const { controller } = createController();
        tabs.push(editorTab(true));
        sideTabs.push(workingTreeDiffTab(true));

        expect(controller.resolveWhenDiffPane(orderDoc(), fakePanel(2).panel)).toBe(true);
    });

    it("counts the diff tabs for a panel whose group the host does not name", () => {
        const { controller } = createController();
        tabs.push(workingTreeDiffTab(false), editorTab(true));

        expect(controller.resolveWhenDiffPane(orderDoc(), fakePanel().panel)).toBe(true);
    });
});

describe("DiffController beside a merge view", () => {
    it("opens the working file as an editor while its live merge tab is open", () => {
        const { controller } = createController();
        tabs.push({ input: undefined, label: mergeTabLabel("order.bpmn", MERGE_CAPTIONS) });

        expect(controller.shouldResolveAsDiff(uri("file", ORDER))).toBe(false);
    });

    it("opens the working file as an editor beside a restored merge tab", () => {
        const { controller } = createController();
        tabs.push({ input: undefined, label: "order.current.bpmn ↔ order.incoming.bpmn" });

        expect(controller.shouldResolveAsDiff(uri("file", ORDER))).toBe(false);
    });

    it("opens the working file as an editor beside a live result comparison", () => {
        const { controller } = createController();
        tabs.push({ input: undefined, label: mergeResultTabLabel("order.bpmn", "incoming") });

        expect(controller.shouldResolveAsDiff(uri("file", ORDER))).toBe(false);
    });

    it("opens the working file as an editor beside a restored result comparison that has not resolved", () => {
        const { controller } = createController();
        tabs.push({ input: undefined, label: "order.incoming.bpmn ↔ order.result.bpmn" });

        expect(controller.shouldResolveAsDiff(uri("file", ORDER))).toBe(false);
    });

    it("still resolves the working file as a diff pane beside a real SCM diff of it while the merge view shows both panes", async () => {
        const ctx = createController();
        const uris = await openMergeView(ctx);
        ctx.controller.resolveDiffPane(fakePanel().panel, mergeDoc(uris.current));
        ctx.controller.resolveDiffPane(fakePanel().panel, mergeDoc(uris.incoming));
        tabs.push(
            { input: undefined, label: mergeTabLabel("order.bpmn", MERGE_CAPTIONS) },
            { input: undefined, label: "order.bpmn (Working Tree)" },
        );

        expect(ctx.controller.shouldResolveAsDiff(uri("file", ORDER))).toBe(true);
    });

    it("resolves a bpmn-merge document as a diff pane, live or ended", () => {
        const { controller } = createController();

        expect(
            controller.shouldResolveAsDiff(
                uri("bpmn-merge", "bpmn-merge:/repo/order.current.bpmn?side%3Dcurrent"),
            ),
        ).toBe(true);
    });

    it("attaches both panes of an opened merge view to its merge session", async () => {
        const ctx = createController();
        const uris = await openMergeView(ctx);

        ctx.controller.resolveDiffPane(fakePanel().panel, mergeDoc(uris.current));
        ctx.controller.resolveDiffPane(fakePanel().panel, mergeDoc(uris.incoming));

        const session = ctx.store.findByUri(uris.current);
        expect(session?.origin).toBe("merge");
        expect(session?.attachedPanes()).toHaveLength(2);
        expect(bootstrapSpy).toHaveBeenCalledTimes(2);
    });

    it("never pairs a bpmn-merge pane as an SCM diff", () => {
        const { controller, store } = createController();
        const { panel } = fakePanel();

        controller.resolveDiffPane(
            panel,
            mergeDoc("bpmn-merge:/repo/order.current.bpmn?side%3Dcurrent%26opening%3Dold"),
        );
        controller.resolveDiffPane(
            fakePanel().panel,
            fakeDoc("file", "/repo/order.current.bpmn", "file:///repo/order.current.bpmn"),
        );

        expect(
            store.paneCountFor(
                "bpmn-merge:/repo/order.current.bpmn?side%3Dcurrent%26opening%3Dold",
            ),
        ).toBe(0);
        expect([...store.allSessions()]).toStrictEqual([]);
    });

    it("shows that the merge view ended on a pane no merge view serves, without a diagram", () => {
        const { controller } = createController();
        const { panel } = fakePanel();
        const restored = "bpmn-merge:/repo/order.current.bpmn?side%3Dcurrent%26opening%3Dold";

        controller.resolveDiffPane(panel, mergeDoc(restored));
        controller.resolveDiffPane(panel, mergeDoc(restored));

        const { html } = (panel as unknown as { webview: { html: string } }).webview;
        expect(html).toContain("data-merge-view-ended");
        expect(html).toContain("This merge view has ended. Open it again from Source Control.");
        expect(html).toContain("default-src 'none'");
        expect(bootstrapSpy).not.toHaveBeenCalled();
    });

    it("joins nothing new when the same panel resolves twice", async () => {
        const ctx = createController();
        const uris = await openMergeView(ctx);
        const { panel } = fakePanel();

        ctx.controller.resolveDiffPane(panel, mergeDoc(uris.current));
        ctx.controller.resolveDiffPane(panel, mergeDoc(uris.current));

        expect(ctx.store.paneCountFor(uris.current)).toBe(1);
        expect(bootstrapSpy).toHaveBeenCalledTimes(1);
    });
});

describe("DiffController.openCompareFilesDiff", () => {
    it("registers the session before invoking vscode.diff", async () => {
        const { controller, store } = createController();

        await controller.openCompareFilesDiff(
            uri("file", "file:///a.bpmn"),
            uri("file", "file:///b.bpmn"),
        );

        // The session must exist by the time vscode.diff resolves the panes,
        // otherwise pane lookup falls through to the SCM heuristic.
        expect(store.findByUri("file:///a.bpmn")).toBeDefined();
        expect(commands.executeCommand).toHaveBeenCalledWith(
            "vscode.diff",
            expect.anything(),
            expect.anything(),
            compareTabLabel("a.bpmn", "b.bpmn"),
            { preview: false },
        );
    });

    it("surfaces vscode.diff failures through the notifier instead of throwing", async () => {
        const { controller, notifier } = createController();
        const boom = new Error("boom");
        vi.mocked(commands.executeCommand).mockRejectedValueOnce(boom);

        await expect(
            controller.openCompareFilesDiff(
                uri("file", "file:///a.bpmn"),
                uri("file", "file:///b.bpmn"),
            ),
        ).resolves.toBeUndefined();

        expect(notifier.logged("error")).toEqual([boom.stack]);
        expect(notifier.errors).toEqual(["Failed to open compare view: boom"]);
    });
});

describe("DiffController.openScmDiff", () => {
    const gitUri = (path: string, ref: string) => {
        const query = JSON.stringify({ path, ref });
        return { scheme: "git", path, query, toString: () => `git:${path}?${query}` } as never;
    };
    const MASTER = gitUri("/repo/order.bpmn", "master");
    const RENAMED = gitUri("/repo/shipping.bpmn", "feature");

    it("opens both versions as one SCM diff whose panes keep the sides it was opened with", async () => {
        const { controller, store } = createController();

        await controller.openScmDiff(MASTER, RENAMED);
        const after = fakePanel();
        controller.resolveDiffPane(after.panel, { uri: RENAMED } as never);
        const before = fakePanel();
        controller.resolveDiffPane(before.panel, { uri: MASTER } as never);

        const session = store.findByUri(String(MASTER));
        expect(session?.origin).toBe("scm");
        expect(session?.beforeUri).toBe(String(MASTER));
        expect(session?.afterUri).toBe(String(RENAMED));
        expect(store.paneCountFor(String(MASTER))).toBe(1);
        expect(store.paneCountFor(String(RENAMED))).toBe(1);
    });

    it("titles the tab with the file and both versions, as the Git extension titles its diffs", async () => {
        const { controller } = createController();

        await controller.openScmDiff(MASTER, gitUri("/repo/order.bpmn", "feature"));

        expect(commands.executeCommand).toHaveBeenCalledWith(
            "vscode.diff",
            MASTER,
            expect.anything(),
            "order.bpmn (master) ↔ order.bpmn (feature)",
            { preview: false },
        );
    });
});

describe("DiffController.resolveDiffPane", () => {
    it("attaches a compare-files pane to its session and bootstraps the webview", () => {
        const { controller, store } = createController();
        store.registerCompareFiles("file:///a.bpmn", "file:///b.bpmn");
        const { panel } = fakePanel();

        controller.resolveDiffPane(panel, fakeDoc("file", "/a.bpmn", "file:///a.bpmn"));

        expect(store.paneCountFor("file:///a.bpmn")).toBe(1);
        expect(bootstrapSpy).toHaveBeenCalled();
    });

    it("pairs two SCM panes sharing a path into a single session", () => {
        const { controller, store } = createController();

        // First (git) pane has no session yet → parked as pending.
        controller.resolveDiffPane(fakePanel().panel, fakeDoc("git", "/x.bpmn", "git:/x.bpmn"));
        expect(store.findByUri("git:/x.bpmn")).toBeUndefined();

        // Second (working-tree) pane shares the path → the pair forms a session
        // reachable from both URIs.
        controller.resolveDiffPane(fakePanel().panel, fakeDoc("file", "/x.bpmn", "file:///x.bpmn"));
        expect(store.findByUri("file:///x.bpmn")).toBeDefined();
        expect(store.findByUri("git:/x.bpmn")).toBeDefined();
    });

    it("puts the working tree after when its pane resolves first", () => {
        const { controller, store } = createController();

        controller.resolveDiffPane(fakePanel().panel, fakeDoc("file", "/x.bpmn", "file:///x.bpmn"));
        controller.resolveDiffPane(fakePanel().panel, fakeDoc("git", "/x.bpmn", "git:/x.bpmn"));

        const [session] = store.allSessions();
        expect([session?.beforeUri, session?.afterUri]).toEqual(["git:/x.bpmn", "file:///x.bpmn"]);
    });

    it("gives a second diff tab of the same file a session of its own", () => {
        const { controller, store } = createController();
        const open = () => {
            tabs.push({ input: undefined, label: "x.bpmn (Working Tree)" });
            const git = fakePanel();
            controller.resolveDiffPane(git.panel, fakeDoc("git", "/x.bpmn", "git:/x.bpmn"));
            const fileUri = uri("file", "file:///x.bpmn");
            const resolvesAsDiff = controller.shouldResolveAsDiff(fileUri);
            controller.resolveDiffPane(
                fakePanel().panel,
                fakeDoc("file", "/x.bpmn", "file:///x.bpmn"),
            );
            return resolvesAsDiff;
        };

        const first = open();
        const second = open();

        expect([first, second]).toEqual([true, true]);
        const sessions = [...store.allSessions()];
        expect(sessions).toHaveLength(2);
        expect(sessions.every((session) => session.isEmpty() === false)).toBe(true);
        expect(sessions[0]!.attachedPanes()).not.toContain(sessions[1]!.after());
    });

    it("pairs two diffs of one file opening interleaved, each Git side with a working-tree side", () => {
        const { controller, store } = createController();
        const open = (scheme: string, value: string) =>
            controller.resolveDiffPane(fakePanel().panel, fakeDoc(scheme, "/x.bpmn", value));

        open("git", "git:/x.bpmn");
        open("git", "git:/x.bpmn");
        open("file", "file:///x.bpmn");
        open("file", "file:///x.bpmn");

        const sides = [...store.allSessions()].map((session) =>
            session.attachedPanes().map((pane) => pane.uri),
        );
        expect(sides).toEqual([
            ["git:/x.bpmn", "file:///x.bpmn"],
            ["git:/x.bpmn", "file:///x.bpmn"],
        ]);
    });

    it("closes one of two diff tabs of a file and keeps the other whole", () => {
        const { controller, store } = createController();
        const panels: ReturnType<typeof fakePanel>[] = [];
        const open = (scheme: string, value: string) => {
            const panel = fakePanel();
            panels.push(panel);
            controller.resolveDiffPane(panel.panel, fakeDoc(scheme, "/x.bpmn", value));
        };
        open("git", "git:/x.bpmn");
        open("file", "file:///x.bpmn");
        open("git", "git:/x.bpmn");
        open("file", "file:///x.bpmn");
        const [kept] = store.allSessions();

        panels[2]!.cbs.dispose?.();
        panels[3]!.cbs.dispose?.();

        expect([...store.allSessions()]).toEqual([kept]);
        expect(kept!.attachedPanes()).toHaveLength(2);
    });

    it("retires the session once its last pane is disposed", () => {
        const { controller, store } = createController();
        store.registerCompareFiles("file:///a.bpmn", "file:///b.bpmn");
        const { panel, cbs } = fakePanel();
        controller.resolveDiffPane(panel, fakeDoc("file", "/a.bpmn", "file:///a.bpmn"));
        expect(store.findByUri("file:///a.bpmn")).toBeDefined();

        cbs.dispose?.();

        expect(store.findByUri("file:///a.bpmn")).toBeUndefined();
    });

    it("closes the diagram diff in the core once both of its panes went", () => {
        const { controller, store, closedDiagramDiffs } = createController();
        store.registerCompareFiles("file:///a.bpmn", "file:///b.bpmn");
        const before = fakePanel();
        const after = fakePanel();
        controller.resolveDiffPane(before.panel, fakeDoc("file", "/a.bpmn", "file:///a.bpmn"));
        controller.resolveDiffPane(after.panel, fakeDoc("file", "/b.bpmn", "file:///b.bpmn"));

        before.cbs.dispose?.();
        const closedWithOnePaneLeft = [...closedDiagramDiffs];
        after.cbs.dispose?.();

        expect(closedWithOnePaneLeft).toStrictEqual([]);
        expect(closedDiagramDiffs).toStrictEqual(["file:///a.bpmn ↔ file:///b.bpmn"]);
    });

    it("closes no diagram diff when a pane that never paired goes", () => {
        const { controller, closedDiagramDiffs } = createController();
        const { panel, cbs } = fakePanel();
        controller.resolveDiffPane(panel, fakeDoc("git", "/x.bpmn", "git:/x.bpmn"));

        cbs.dispose?.();

        expect(closedDiagramDiffs).toStrictEqual([]);
    });
});

describe("DiffController.resolveWhenDiffPane", () => {
    it("takes a diff pane over from the editor and bootstraps it", () => {
        const { controller, store } = createController();
        store.registerCompareFiles("file:///a.bpmn", "file:///b.bpmn");
        const { resolveWhenDiffPane } = controller;

        const handled = resolveWhenDiffPane(
            fakeDoc("file", "/a.bpmn", "file:///a.bpmn"),
            fakePanel().panel,
        );

        expect(handled).toBe(true);
        expect(store.paneCountFor("file:///a.bpmn")).toBe(1);
        expect(bootstrapSpy).toHaveBeenCalled();
    });

    it("leaves a file outside any diff to the editor", () => {
        const { controller, store } = createController();
        const { resolveWhenDiffPane } = controller;

        const handled = resolveWhenDiffPane(
            fakeDoc("file", "/c.bpmn", "file:///c.bpmn"),
            fakePanel().panel,
        );

        expect(handled).toBe(false);
        expect(store.paneCountFor("file:///c.bpmn")).toBe(0);
        expect(bootstrapSpy).not.toHaveBeenCalled();
    });
});

describe("DiffController message dispatch", () => {
    /** Resolves a pane and returns the captured webview message handler. */
    function paneWithMessageHandler() {
        const ctx = createController();
        const { panel, cbs } = fakePanel();
        ctx.controller.resolveDiffPane(panel, fakeDoc("git", "/m.bpmn", "git:/m.bpmn"));
        return { ...ctx, send: (m: unknown) => cbs.message?.(m) };
    }

    it("routes each webview command to its diff-service method", async () => {
        const { diffService, send } = paneWithMessageHandler();

        await send({ type: "GetBpmnFileCommand" });
        expect(diffService.sendViewerFile).toHaveBeenCalled();

        await send({ type: "DiffReadyCommand" });
        expect(diffService.markReady).toHaveBeenCalled();

        await send({ type: "ViewportChangedCommand", viewport: { scrollX: 1 } });
        expect(diffService.forwardViewport).toHaveBeenCalledWith(expect.anything(), {
            scrollX: 1,
        });

        await send({ type: "CursorChangedCommand", index: 3 });
        expect(diffService.forwardCursor).toHaveBeenCalledWith(expect.anything(), 3);
    });

    it("logs a pane's error under the pane's file name", async () => {
        const { notifier, send } = paneWithMessageHandler();

        await send({ type: "LogErrorCommand", message: "import failed" });

        expect(notifier.logged("error")).toEqual(["[webview:m.bpmn] import failed"]);
    });

    it("hands each pane's panel to the merge keyboard", () => {
        const keyboard = { watch: vi.fn() };
        const { controller } = createController(".bpmn", keyboard);
        const { panel } = fakePanel();

        controller.resolveDiffPane(panel, fakeDoc("git", "/m.bpmn", "git:/m.bpmn"));

        expect(keyboard.watch).toHaveBeenCalledExactlyOnceWith(panel, expect.anything());
    });

    it("ignores unknown command types", async () => {
        const { diffService, send } = paneWithMessageHandler();

        await send({ type: "NotAThing" });

        expect(diffService.sendViewerFile).not.toHaveBeenCalled();
        expect(diffService.markReady).not.toHaveBeenCalled();
    });
});

describe("DiffController.swapCompareFilesSides", () => {
    it("reopens a compare-files diff with the sides reversed", async () => {
        const { controller, store } = createController();
        store.registerCompareFiles("file:///a.bpmn", "file:///b.bpmn");
        const { panel, cbs } = fakePanel();
        controller.resolveDiffPane(panel, fakeDoc("file", "/a.bpmn", "file:///a.bpmn"));
        vi.mocked(commands.executeCommand).mockClear();

        await cbs.message?.({ type: "SwapCompareSidesCommand" });

        // before=a / after=b → the reopened diff swaps them: after on the left.
        const call = vi
            .mocked(commands.executeCommand)
            .mock.calls.find((c) => c[0] === "vscode.diff");
        expect((call?.[1] as { toString(): string }).toString()).toBe("file:///b.bpmn");
        expect((call?.[2] as { toString(): string }).toString()).toBe("file:///a.bpmn");
    });

    it("does nothing for a pane with no session", async () => {
        const { controller } = createController();
        const { cbs } = fakePanel();
        // A lone SCM pane never pairs, so it has no session.
        controller.resolveDiffPane(fakePanel().panel, fakeDoc("git", "/p.bpmn", "git:/p.bpmn"));
        const isolated = fakePanel();
        controller.resolveDiffPane(isolated.panel, fakeDoc("git", "/q.bpmn", "git:/q.bpmn"));
        vi.mocked(commands.executeCommand).mockClear();

        await isolated.cbs.message?.({ type: "SwapCompareSidesCommand" });
        // Reference cbs so the unused-binding lint stays quiet without altering intent.
        void cbs;

        expect(commands.executeCommand).not.toHaveBeenCalled();
    });

    it("does nothing for an SCM session (swap is compare-files only)", async () => {
        const { controller, store } = createController();
        controller.resolveDiffPane(fakePanel().panel, fakeDoc("git", "/s.bpmn", "git:/s.bpmn"));
        const file = fakePanel();
        controller.resolveDiffPane(file.panel, fakeDoc("file", "/s.bpmn", "file:///s.bpmn"));
        expect(store.findByUri("file:///s.bpmn")).toBeDefined();
        vi.mocked(commands.executeCommand).mockClear();

        await file.cbs.message?.({ type: "SwapCompareSidesCommand" });

        expect(commands.executeCommand).not.toHaveBeenCalled();
    });
});

describe("DiffController configuration", () => {
    it("registers a configuration listener on the extension context", () => {
        const { controller } = createController();
        const subscription = { dispose: vi.fn() };
        vi.mocked(workspace.onDidChangeConfiguration).mockReturnValueOnce(subscription as never);
        const context = { subscriptions: [] as unknown[] };

        controller.register(context as never);

        expect(workspace.onDidChangeConfiguration).toHaveBeenCalled();
        expect(context.subscriptions).toContain(subscription);
    });

    it("rebroadcasts the language only when the language setting changes", () => {
        const { controller, diffService } = createController();
        let handler: (event: { affectsConfiguration(key: string): boolean }) => void = () => {};
        vi.mocked(workspace.onDidChangeConfiguration).mockImplementation((cb) => {
            handler = cb as never;
            return { dispose: vi.fn() } as never;
        });
        controller.register({ subscriptions: [] } as never);

        handler({ affectsConfiguration: () => false });
        expect(diffService.rebroadcastLanguage).not.toHaveBeenCalled();

        handler({ affectsConfiguration: (key) => key === "miragon.bpmnModeler.language" });
        expect(diffService.rebroadcastLanguage).toHaveBeenCalled();
    });
});

describe("DiffController file changes", () => {
    type TextChange = { document: { uri: { toString(): string } }; contentChanges: unknown[] };

    function registerFollowingTextChanges() {
        const created = createController();
        let changed: (event: TextChange) => void = () => {};
        const subscription = { dispose: vi.fn() };
        vi.mocked(workspace.onDidChangeTextDocument).mockImplementation((listener) => {
            changed = listener as never;
            return subscription as never;
        });
        const context = { subscriptions: [] as unknown[] };
        created.controller.register(context as never);
        return {
            ...created,
            changed: (event: TextChange) => changed(event),
            context,
            subscription,
        };
    }

    const ORDER_V2 = "file:///repo/order-v2.bpmn";
    const typed = (uri: string): TextChange => ({
        document: { uri: parsedUri(uri) },
        contentChanges: [{ text: "<x/>" }],
    });

    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("has the diff panes of a document whose text changed follow it", () => {
        const { diffService, changed, context, subscription } = registerFollowingTextChanges();

        changed(typed(ORDER));
        vi.runAllTimers();

        expect(diffService.followFileChange).toHaveBeenCalledWith(ORDER);
        expect(context.subscriptions).toContain(subscription);
    });

    it("follows a burst of changes, as typing makes, once it pauses, for each document on its own", () => {
        const { diffService, changed } = registerFollowingTextChanges();

        changed(typed(ORDER));
        changed(typed(ORDER_V2));
        changed(typed(ORDER));

        expect(diffService.followFileChange).not.toHaveBeenCalled();

        vi.runAllTimers();

        expect(vi.mocked(diffService.followFileChange).mock.calls).toEqual([[ORDER_V2], [ORDER]]);
    });

    it("follows no change still waiting once the extension deactivates", () => {
        const { diffService, changed, context } = registerFollowingTextChanges();
        changed(typed(ORDER));

        for (const disposable of context.subscriptions) {
            (disposable as { dispose(): void }).dispose();
        }
        vi.runAllTimers();

        expect(diffService.followFileChange).not.toHaveBeenCalled();
    });

    it("ignores a change that leaves the text as it was, as a save does", () => {
        const { diffService, changed } = registerFollowingTextChanges();

        changed({ document: { uri: parsedUri(ORDER) }, contentChanges: [] });
        vi.runAllTimers();

        expect(diffService.followFileChange).not.toHaveBeenCalled();
    });
});
