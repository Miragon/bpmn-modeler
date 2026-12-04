import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import {
    ApplyDiffHighlightsQuery,
    BpmnFileQuery,
    type CursorChangedCommand,
    type MergeResultComparison,
    type SwitchMergeComparisonCommand,
    type DiffReadyCommand,
    type DiffSelectionChangedCommand,
    type LogErrorCommand,
    type ShowElementXmlChangesCommand,
    type SwapCompareSidesCommand,
    type SyncDocumentCommand,
    SyncCursorQuery,
    SyncDiffPlaneQuery,
    SyncDiffSelectionQuery,
    SyncViewportQuery,
    type ViewportChangedCommand,
} from "@miragon/bpmn-modeler-shared";
import type { DiffOrigin } from "@miragon/bpmn-modeler-types";

// The real diff primitives need a live bpmn-js canvas, which jsdom cannot load.
const fakes = vi.hoisted(() => {
    type Viewport = { x: number; y: number; width: number; height: number };

    class FakeDiffViewer {
        static last: FakeDiffViewer;
        importXML = vi.fn(async (_xml: string) => ({ warnings: [] }));
        clearHighlights = vi.fn();
        applyHighlights = vi.fn();
        setViewport = vi.fn();
        showPlane = vi.fn((_planeId: string) => true);
        planeListener: ((planeId: string) => void) | undefined;
        onPlaneChanged = vi.fn((listener: (planeId: string) => void) => {
            this.planeListener = listener;
        });
        viewportListener: ((viewport: Viewport) => void) | undefined;
        onViewportChanged = vi.fn((listener: (viewport: Viewport) => void) => {
            this.viewportListener = listener;
        });
        mirrorSelection = vi.fn((_elementId: string | undefined) => true);
        selectStep = vi.fn(
            (_elementId: string | undefined, _options: { keepInView: boolean }) => true,
        );
        selectionListener: ((elementId: string | undefined) => void) | undefined;
        onSelectedElementChanged = vi.fn((listener: (elementId: string | undefined) => void) => {
            this.selectionListener = listener;
        });
        constructor(
            readonly container: HTMLElement,
            readonly options: { additionalModules?: unknown[] } = {},
        ) {
            FakeDiffViewer.last = this;
        }
    }

    class FakeDiffNavigator {
        static last: FakeDiffNavigator;
        canStep = true;
        setChanges = vi.fn();
        cycleLength = 3;
        applyCursor = vi.fn((_index: number): boolean => false);
        reset = vi.fn();
        advance = vi.fn((_direction: 1 | -1): number | undefined => undefined);
        currentChangeId: string | undefined = undefined;
        drawsCurrentChange = false;
        /** Lands each step on `changeId`, drawn on this pane or not. */
        landOn(changeId: string, drawn: boolean, cursor = 0): void {
            this.advance.mockImplementation(() => {
                this.currentChangeId = changeId;
                this.drawsCurrentChange = drawn;
                return cursor;
            });
            this.applyCursor.mockImplementation(() => {
                this.currentChangeId = changeId;
                this.drawsCurrentChange = drawn;
                return drawn;
            });
        }
        constructor() {
            FakeDiffNavigator.last = this;
        }
    }

    class FakeDiffLegend {
        static last: FakeDiffLegend;
        update = vi.fn();
        reserveRoomOn = vi.fn();
        readonly extension = document.createElement("div");
        extensionElement(): HTMLElement {
            return this.extension;
        }
        constructor(
            readonly parent: HTMLElement,
            readonly callbacks: {
                onPrevious(): void;
                onNext(): void;
                onSwap?(): void;
                onShowAll?(): void;
            },
        ) {
            FakeDiffLegend.last = this;
        }
    }

    class FakeDiffSideLabel {
        static last: FakeDiffSideLabel | undefined;
        showFilename = vi.fn();
        showPlaneMissing = vi.fn();
        constructor(
            readonly parent: HTMLElement,
            readonly side: "before" | "after",
        ) {
            FakeDiffSideLabel.last = this;
        }
    }

    type ElementXmlChangesEntryConfig = {
        canShowElementXmlChanges(): boolean;
        showElementXmlChanges(elementId: string): void;
    };
    const elementXmlChanges = { config: undefined as ElementXmlChangesEntryConfig | undefined };

    return {
        FakeDiffViewer,
        FakeDiffNavigator,
        FakeDiffLegend,
        FakeDiffSideLabel,
        elementXmlChanges,
    };
});

vi.mock("./elementXmlContextPad", () => ({
    createElementXmlChangesModule: (config: NonNullable<typeof fakes.elementXmlChanges.config>) => {
        fakes.elementXmlChanges.config = config;
        return { elementXmlChangesEntryConfig: ["value", config] };
    },
}));

vi.mock("@miragon/bpmn-modeler/viewer", () => ({
    DiffViewer: fakes.FakeDiffViewer,
    DiffNavigator: fakes.FakeDiffNavigator,
    DiffSideLabel: fakes.FakeDiffSideLabel,
}));

vi.mock("@miragon/bpmn-modeler-browser", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@miragon/bpmn-modeler-browser")>()),
    DiffLegendView: fakes.FakeDiffLegend,
}));

import { DiffMode } from "./diffMode";

const viewer = () => fakes.FakeDiffViewer.last;
const navigator = () => fakes.FakeDiffNavigator.last;
const legend = () => fakes.FakeDiffLegend.last;
const sideLabel = () => fakes.FakeDiffSideLabel.last;

type PostedByDiffMode = Parameters<ConstructorParameters<typeof DiffMode>[2]["postMessage"]>[0];

function dispatch(data: unknown): void {
    window.dispatchEvent(new MessageEvent("message", { data }));
}

function highlights(
    origin: DiffOrigin,
    side: "before" | "after" = "after",
    elementXmlChanges = false,
    comparison?: MergeResultComparison,
    paneVersion?: string,
) {
    return new ApplyDiffHighlightsQuery(
        side,
        ["Added_1"],
        ["Removed_1"],
        ["Changed_1"],
        ["Moved_1"],
        { added: 1, removed: 1, changed: 1, layoutChanged: 1 },
        ["Changed_1", "Added_1", "Removed_1"],
        origin,
        "after.bpmn",
        { elementXmlChanges, comparison, paneVersion },
    );
}

describe("DiffMode", () => {
    let windowAddEventListener: ReturnType<typeof vi.spyOn>;
    const host = {
        postMessage: vi.fn(),
        getState: vi.fn(),
        setState: vi.fn(),
        updateState: vi.fn(),
    };
    const posted = () => host.postMessage.mock.calls.map(([message]) => message);

    async function startDiffPane(xml = "<before />"): Promise<DiffMode> {
        const diffMode = new DiffMode(
            document.createElement("div"),
            document.createElement("div"),
            host,
        );
        await diffMode.startWith(xml);
        return diffMode;
    }

    beforeEach(() => {
        windowAddEventListener = vi.spyOn(window, "addEventListener");
    });

    afterEach(() => {
        for (const [type, listener, options] of windowAddEventListener.mock.calls) {
            window.removeEventListener(type, listener as EventListener, options);
        }
        vi.restoreAllMocks();
        host.postMessage.mockReset();
        fakes.FakeDiffSideLabel.last = undefined;
        delete document.body.dataset.diffSide;
    });

    describe("initial import", () => {
        it("reports the pane ready once the initial XML is imported", async () => {
            await startDiffPane("<initial />");

            expect(viewer().importXML).toHaveBeenCalledWith("<initial />");
            expect(posted()).toEqual([expect.objectContaining({ type: "DiffReadyCommand" })]);
            expect(viewer().importXML.mock.invocationCallOrder[0]).toBeLessThan(
                host.postMessage.mock.invocationCallOrder[0],
            );
        });

        it.each([
            [new Error("bad"), "DiffViewer import failed: bad", expect.any(String)],
            ["boom", "DiffViewer import failed: boom", expect.any(String)],
        ])(
            "logs a failed import of %j instead of reporting ready",
            async (reason, message, stack) => {
                vi.spyOn(console, "error").mockImplementation(() => undefined);
                const diffMode = new DiffMode(
                    document.createElement("div"),
                    document.createElement("div"),
                    host,
                );
                viewer().importXML.mockRejectedValueOnce(reason);

                await diffMode.startWith("<broken />");

                expect(posted()).toEqual([
                    expect.objectContaining({ type: "LogErrorCommand", message, stack }),
                ]);
            },
        );
    });

    describe("a changed file the host sends again", () => {
        it("imports it and reports the pane ready again, so the host diffs anew", async () => {
            await startDiffPane("<initial />");
            host.postMessage.mockReset();

            dispatch(new BpmnFileQuery("<changed />", undefined, "viewer"));

            await vi.waitFor(() =>
                expect(posted()).toEqual([expect.objectContaining({ type: "DiffReadyCommand" })]),
            );
            expect(viewer().importXML).toHaveBeenLastCalledWith("<changed />");
        });

        it("goes back to the sub-process plane it showed, which the import left", async () => {
            await startDiffPane("<initial />");
            dispatch(new SyncDiffPlaneQuery("SubProcess_1"));
            viewer().showPlane.mockClear();
            host.postMessage.mockReset();

            dispatch(new BpmnFileQuery("<changed />", undefined, "viewer"));

            await vi.waitFor(() => expect(posted()).toHaveLength(1));
            expect(viewer().showPlane.mock.calls).toEqual([["SubProcess_1"]]);
            expect(viewer().showPlane.mock.invocationCallOrder[0]).toBeLessThan(
                host.postMessage.mock.invocationCallOrder[0],
            );
        });

        it("enters the partner's plane its old version lacked once the new one has it", async () => {
            await startDiffPane("<initial />");
            dispatch(highlights("scm"));
            viewer().showPlane.mockReturnValueOnce(false);
            dispatch(new SyncDiffPlaneQuery("SubProcess_2"));
            viewer().showPlane.mockClear();
            sideLabel()?.showPlaneMissing.mockClear();
            host.postMessage.mockReset();

            dispatch(new BpmnFileQuery("<changed />", undefined, "viewer"));
            await vi.waitFor(() => expect(posted()).toHaveLength(1));
            dispatch(new SyncViewportQuery({ x: 1, y: 2, width: 3, height: 4 }));

            expect(viewer().showPlane.mock.calls).toEqual([["SubProcess_2"]]);
            expect(sideLabel()?.showPlaneMissing).toHaveBeenLastCalledWith(false);
            expect(viewer().setViewport).toHaveBeenCalled();
        });

        it("keeps noting the partner's plane its new version lacks too, instead of the plane it showed", async () => {
            await startDiffPane("<initial />");
            dispatch(highlights("scm"));
            dispatch(new SyncDiffPlaneQuery("SubProcess_1"));
            viewer().showPlane.mockReturnValueOnce(false);
            dispatch(new SyncDiffPlaneQuery("SubProcess_2"));
            viewer().showPlane.mockClear().mockReturnValueOnce(false);
            host.postMessage.mockReset();

            dispatch(new BpmnFileQuery("<changed />", undefined, "viewer"));
            await vi.waitFor(() => expect(posted()).toHaveLength(1));
            dispatch(new SyncViewportQuery({ x: 1, y: 2, width: 3, height: 4 }));
            viewer().viewportListener?.({ x: 5, y: 6, width: 7, height: 8 });

            expect(viewer().showPlane.mock.calls).toEqual([["SubProcess_2"]]);
            expect(sideLabel()?.showPlaneMissing).toHaveBeenLastCalledWith(true);
            expect(viewer().setViewport).not.toHaveBeenCalled();
            expect(posted()).toEqual([expect.objectContaining({ type: "DiffReadyCommand" })]);
        });

        it("stays on the opening plane it showed", async () => {
            await startDiffPane("<initial />");
            host.postMessage.mockReset();

            dispatch(new BpmnFileQuery("<changed />", undefined, "viewer"));

            await vi.waitFor(() => expect(posted()).toHaveLength(1));
            expect(viewer().showPlane).not.toHaveBeenCalled();
        });

        it("logs a changed file it cannot import instead of reporting ready", async () => {
            vi.spyOn(console, "error").mockImplementation(() => undefined);
            await startDiffPane("<initial />");
            host.postMessage.mockReset();
            viewer().importXML.mockRejectedValueOnce(new Error("bad"));

            dispatch(new BpmnFileQuery("<broken />", undefined, "viewer"));

            await vi.waitFor(() =>
                expect(posted()).toEqual([
                    expect.objectContaining({
                        type: "LogErrorCommand",
                        message: "DiffViewer import failed: bad",
                    }),
                ]),
            );
        });
    });

    describe("highlights from the host", () => {
        it("repaints every change category and tags the pane's side", async () => {
            await startDiffPane();

            dispatch(highlights("compare-files"));

            expect(document.body.dataset.diffSide).toBe("after");
            expect(viewer().applyHighlights.mock.calls).toEqual([
                [["Added_1"], "diff-added"],
                [["Removed_1"], "diff-removed"],
                [["Changed_1"], "diff-changed"],
                [["Moved_1"], "diff-layout-changed"],
            ]);
            expect(viewer().clearHighlights.mock.invocationCallOrder[0]).toBeLessThan(
                viewer().applyHighlights.mock.invocationCallOrder[0],
            );
            expect(navigator().setChanges).toHaveBeenCalledWith([
                "Changed_1",
                "Added_1",
                "Removed_1",
            ]);
        });

        it("lets the legend step only when the navigator has a change to step to", async () => {
            await startDiffPane();
            navigator().canStep = false;

            dispatch(highlights("scm"));

            expect(legend().update).toHaveBeenCalledWith(
                expect.objectContaining({
                    counts: { added: 1, removed: 1, changed: 1, layoutChanged: 1 },
                    canStep: false,
                }),
            );
        });

        it("offers the swap button only when comparing files", async () => {
            await startDiffPane();
            const counts = { added: 1, removed: 1, changed: 1, layoutChanged: 1 };

            dispatch(highlights("compare-files"));
            dispatch(highlights("scm"));

            expect(legend().update.mock.calls).toEqual([
                [{ counts, showSwap: true, canStep: true, showChanges: false, showControls: true }],
                [
                    {
                        counts,
                        showSwap: false,
                        canStep: true,
                        showChanges: false,
                        showControls: true,
                    },
                ],
            ]);
        });

        it("labels the pane with its side, or with the file when comparing files", async () => {
            const canvas = document.createElement("div");
            const diffMode = new DiffMode(canvas, document.createElement("div"), host);
            await diffMode.startWith("<before />");

            dispatch(highlights("compare-files", "before"));
            dispatch(highlights("scm", "before"));

            expect(sideLabel()?.parent).toBe(canvas);
            expect(sideLabel()?.side).toBe("before");
            expect(sideLabel()?.showFilename.mock.calls).toEqual([["after.bpmn"], [undefined]]);
        });

        it("labels a Git diff's pane with its side and the version it shows", async () => {
            await startDiffPane();

            dispatch(highlights("scm", "before", false, undefined, "HEAD"));

            expect(sideLabel()?.showFilename).toHaveBeenLastCalledWith("Old version: HEAD");
        });

        it("splits one bar across both panes: the changes left, the controls right", async () => {
            await startDiffPane();

            dispatch(highlights("compare-files", "before"));

            expect(legend().update).toHaveBeenCalledWith(
                expect.objectContaining({
                    showChanges: true,
                    showControls: false,
                    showSwap: false,
                }),
            );
        });
    });

    describe("highlights during the initial import", () => {
        function startGatedDiffPane() {
            const diffMode = new DiffMode(
                document.createElement("div"),
                document.createElement("div"),
                host,
            );
            let finishImport!: () => void;
            let failImport!: (reason: Error) => void;
            viewer().importXML.mockReturnValueOnce(
                new Promise((resolve, reject) => {
                    finishImport = () => resolve({ warnings: [] });
                    failImport = reject;
                }),
            );
            const started = diffMode.startWith("<before />");
            return { started, finishImport: () => finishImport(), failImport };
        }

        it("paints highlights that arrive during the initial import once it finishes", async () => {
            const { started, finishImport } = startGatedDiffPane();

            dispatch(highlights("compare-files"));
            dispatch(highlights("scm"));
            expect(viewer().applyHighlights).not.toHaveBeenCalled();
            expect(legend().update).not.toHaveBeenCalled();

            finishImport();
            await started;

            expect(viewer().clearHighlights).toHaveBeenCalledOnce();
            expect(legend().update).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ showSwap: false }),
            );
            expect(posted()).toEqual([expect.objectContaining({ type: "DiffReadyCommand" })]);
            expect(legend().update.mock.invocationCallOrder[0]).toBeLessThan(
                host.postMessage.mock.invocationCallOrder[0],
            );
        });

        it("drops highlights held for an import that failed", async () => {
            vi.spyOn(console, "error").mockImplementation(() => undefined);
            const { started, failImport } = startGatedDiffPane();

            dispatch(highlights("compare-files"));
            failImport(new Error("bad"));
            await started;

            expect(viewer().applyHighlights).not.toHaveBeenCalled();
            expect(legend().update).not.toHaveBeenCalled();
        });
    });

    describe("partner pane sync", () => {
        it("follows the partner's viewport without echoing it", async () => {
            await startDiffPane();
            host.postMessage.mockClear();
            const viewport = { x: 10, y: 20, width: 300, height: 200 };

            dispatch(new SyncViewportQuery(viewport));

            expect(viewer().setViewport).toHaveBeenCalledWith(viewport);
            expect(host.postMessage).not.toHaveBeenCalled();
        });

        it("follows the partner's cursor without echoing it", async () => {
            await startDiffPane();
            host.postMessage.mockClear();

            dispatch(new SyncCursorQuery(2));

            expect(navigator().applyCursor).toHaveBeenCalledWith(2);
            expect(host.postMessage).not.toHaveBeenCalled();
        });

        it("goes back to the whole diagram when the partner does, without echoing it", async () => {
            await startDiffPane();
            host.postMessage.mockClear();

            dispatch(new SyncCursorQuery(-1));

            expect(navigator().reset).toHaveBeenCalledOnce();
            expect(navigator().applyCursor).not.toHaveBeenCalled();
            expect(host.postMessage).not.toHaveBeenCalled();
        });

        it("shows the position of the change the partner stepped to", async () => {
            await startDiffPane();
            dispatch(highlights("scm"));

            dispatch(new SyncCursorQuery(2));

            expect(legend().update).toHaveBeenLastCalledWith(
                expect.objectContaining({ position: { index: 2, total: 3 } }),
            );
        });

        it("reports the plane the user enters to the host", async () => {
            await startDiffPane();
            host.postMessage.mockClear();

            viewer().planeListener?.("Sub_1");

            expect(posted()).toEqual([
                expect.objectContaining({ type: "DiffPlaneChangedCommand", planeId: "Sub_1" }),
            ]);
        });

        it("enters the partner's plane, and labels the pane when its version has none", async () => {
            await startDiffPane();
            dispatch(highlights("scm"));
            host.postMessage.mockClear();
            viewer().showPlane.mockReturnValueOnce(true).mockReturnValueOnce(false);

            dispatch(new SyncDiffPlaneQuery("Sub_1"));
            dispatch(new SyncDiffPlaneQuery("Sub_2"));

            expect(viewer().showPlane.mock.calls).toEqual([["Sub_1"], ["Sub_2"]]);
            expect(sideLabel()?.showPlaneMissing.mock.calls).toEqual([[false], [true]]);
            expect(host.postMessage).not.toHaveBeenCalled();
        });

        it("clears the missing-plane note once the panes step or show all", async () => {
            await startDiffPane();
            dispatch(highlights("scm"));
            navigator().advance.mockReturnValueOnce(0);

            legend().callbacks.onNext();
            dispatch(new SyncCursorQuery(1));
            legend().callbacks.onShowAll?.();

            expect(sideLabel()?.showPlaneMissing.mock.calls).toEqual([[false], [false], [false]]);
        });

        it("syncs no viewport while its version lacks the partner's plane", async () => {
            await startDiffPane();
            dispatch(highlights("scm"));
            viewer().showPlane.mockReturnValueOnce(false);
            dispatch(new SyncDiffPlaneQuery("Sub_2"));
            host.postMessage.mockClear();

            dispatch(new SyncViewportQuery({ x: 1, y: 2, width: 3, height: 4 }));
            viewer().viewportListener?.({ x: 5, y: 6, width: 7, height: 8 });

            expect(viewer().setViewport).not.toHaveBeenCalled();
            expect(host.postMessage).not.toHaveBeenCalled();
        });

        it("reports a user pan or zoom to the host", async () => {
            await startDiffPane();
            const viewport = { x: 1, y: 2, width: 3, height: 4 };

            viewer().viewportListener?.(viewport);

            expect(posted()).toContainEqual(
                expect.objectContaining({ type: "ViewportChangedCommand", viewport }),
            );
        });
    });

    describe("element XML changes", () => {
        const entryConfig = () => fakes.elementXmlChanges.config!;

        it("gives the pane its context pad", async () => {
            await startDiffPane();

            expect(viewer().options.additionalModules).toEqual([
                { elementXmlChangesEntryConfig: ["value", entryConfig()] },
            ]);
        });

        it("offers the entry only while the host says it can show XML changes", async () => {
            await startDiffPane();
            const offered = [entryConfig().canShowElementXmlChanges()];

            dispatch(highlights("scm", "after", true));
            offered.push(entryConfig().canShowElementXmlChanges());
            dispatch(highlights("scm", "after", false));
            offered.push(entryConfig().canShowElementXmlChanges());

            expect(offered).toEqual([false, true, false]);
        });

        it("asks the host for an element's XML changes", async () => {
            await startDiffPane();
            host.postMessage.mockClear();

            entryConfig().showElementXmlChanges("Task_1");

            expect(posted()).toEqual([
                expect.objectContaining({
                    type: "ShowElementXmlChangesCommand",
                    elementId: "Task_1",
                }),
            ]);
        });

        it("reports the element the user selects to the host", async () => {
            await startDiffPane();
            host.postMessage.mockClear();

            viewer().selectionListener?.("Task_1");

            expect(posted()).toEqual([
                expect.objectContaining({
                    type: "DiffSelectionChangedCommand",
                    elementId: "Task_1",
                }),
            ]);
        });

        it("reports a cleared or multiple selection to the host as no element", async () => {
            await startDiffPane();
            host.postMessage.mockClear();

            viewer().selectionListener?.(undefined);

            expect(posted()).toEqual([
                expect.objectContaining({ type: "DiffSelectionChangedCommand", elementId: "" }),
            ]);
        });

        it.each([
            ["the partner's element", "Task_1", "Task_1"],
            ["no element when the partner selected none", "", undefined],
        ])("selects %s without echoing it", async (_case, partnerElementId, mirrored) => {
            await startDiffPane();
            host.postMessage.mockClear();

            dispatch(new SyncDiffSelectionQuery(partnerElementId));

            expect(viewer().mirrorSelection).toHaveBeenCalledExactlyOnceWith(mirrored);
            expect(host.postMessage).not.toHaveBeenCalled();
        });
    });

    describe("legend controls", () => {
        it("steps forward and backward and reports the new cursor", async () => {
            await startDiffPane();
            host.postMessage.mockClear();
            navigator().advance.mockReturnValueOnce(3).mockReturnValueOnce(2);

            legend().callbacks.onNext();
            legend().callbacks.onPrevious();

            expect(navigator().advance.mock.calls).toEqual([[1], [-1]]);
            expect(posted()).toEqual([
                expect.objectContaining({ type: "CursorChangedCommand", index: 3 }),
                expect.objectContaining({ type: "CursorChangedCommand", index: 2 }),
            ]);
        });

        it("shows the position of the change it stepped to", async () => {
            await startDiffPane();
            dispatch(highlights("scm"));
            navigator().advance.mockReturnValueOnce(0);

            legend().callbacks.onNext();

            expect(legend().update).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    counts: expect.any(Object),
                    position: { index: 0, total: 3 },
                }),
            );
        });

        it("reports nothing when there is no change to step to", async () => {
            await startDiffPane();
            host.postMessage.mockClear();

            legend().callbacks.onNext();

            expect(host.postMessage).not.toHaveBeenCalled();
        });

        it("goes back to the whole diagram with Show all, and takes the partner along", async () => {
            await startDiffPane();
            dispatch(highlights("scm"));
            host.postMessage.mockClear();

            legend().callbacks.onShowAll?.();

            expect(navigator().reset).toHaveBeenCalledOnce();
            expect(legend().update).toHaveBeenLastCalledWith(
                expect.not.objectContaining({ position: expect.anything() }),
            );
            expect(posted()).toEqual([
                expect.objectContaining({ type: "CursorChangedCommand", index: -1 }),
            ]);
        });

        it("asks the host to swap the compared files", async () => {
            await startDiffPane();
            host.postMessage.mockClear();

            legend().callbacks.onSwap?.();

            expect(posted()).toEqual([
                expect.objectContaining({ type: "SwapCompareSidesCommand" }),
            ]);
        });
    });

    describe("a step selects the change it lands on", () => {
        it("selects a change it draws, keeps it in view and reports it after the cursor", async () => {
            await startDiffPane();
            dispatch(highlights("scm", "after", true));
            host.postMessage.mockClear();
            navigator().landOn("Changed_1", true, 0);

            legend().callbacks.onNext();

            expect(viewer().selectStep).toHaveBeenCalledExactlyOnceWith("Changed_1", {
                keepInView: true,
            });
            expect(posted()).toEqual([
                expect.objectContaining({ type: "CursorChangedCommand", index: 0 }),
                expect.objectContaining({
                    type: "DiffSelectionChangedCommand",
                    elementId: "Changed_1",
                }),
            ]);
        });

        it("drops its selection on a change only the partner draws, and still reports the change", async () => {
            await startDiffPane();
            dispatch(highlights("scm", "after", true));
            host.postMessage.mockClear();
            navigator().landOn("Removed_1", false, 2);

            legend().callbacks.onPrevious();

            expect(viewer().selectStep).toHaveBeenCalledExactlyOnceWith(undefined, {
                keepInView: false,
            });
            expect(posted()).toEqual([
                expect.objectContaining({ type: "CursorChangedCommand", index: 2 }),
                expect.objectContaining({
                    type: "DiffSelectionChangedCommand",
                    elementId: "Removed_1",
                }),
            ]);
        });

        it("asks for no XML changes, so a step opens no XML diff", async () => {
            await startDiffPane();
            dispatch(highlights("scm", "after", true));
            host.postMessage.mockClear();
            navigator().landOn("Changed_1", true);

            legend().callbacks.onNext();

            expect(posted()).not.toContainEqual(
                expect.objectContaining({ type: "ShowElementXmlChangesCommand" }),
            );
        });

        it.each<[string, string, boolean, string | undefined, boolean]>([
            [
                "selects the partner's change, leaving it to the partner to keep in view",
                "Changed_1",
                true,
                "Changed_1",
                false,
            ],
            ["keeps a change in view that only this pane draws", "Added_1", true, "Added_1", true],
            ["drops its selection on a change it lacks", "Removed_1", false, undefined, false],
        ])(
            "%s on the partner's step, without echoing it",
            async (_case, changeId, drawn, selected, keepInView) => {
                await startDiffPane();
                dispatch(highlights("scm", "after", true));
                host.postMessage.mockClear();
                navigator().landOn(changeId, drawn);

                dispatch(new SyncCursorQuery(1));

                expect(viewer().selectStep).toHaveBeenCalledExactlyOnceWith(selected, {
                    keepInView,
                });
                expect(host.postMessage).not.toHaveBeenCalled();
            },
        );

        it("selects after the partner's cursor entered the change's plane, and mirrors the partner's report without echoing it", async () => {
            await startDiffPane();
            dispatch(highlights("scm", "after", true));
            host.postMessage.mockClear();
            navigator().landOn("Changed_1", true);

            dispatch(new SyncCursorQuery(0));
            dispatch(new SyncDiffSelectionQuery("Changed_1"));

            expect(navigator().applyCursor.mock.invocationCallOrder[0]).toBeLessThan(
                viewer().selectStep.mock.invocationCallOrder[0],
            );
            expect(viewer().mirrorSelection).toHaveBeenCalledExactlyOnceWith("Changed_1");
            expect(host.postMessage).not.toHaveBeenCalled();
        });

        it("keeps the selection with Show all", async () => {
            await startDiffPane();
            dispatch(highlights("scm"));

            legend().callbacks.onShowAll?.();
            dispatch(new SyncCursorQuery(-1));

            expect(viewer().selectStep).not.toHaveBeenCalled();
            expect(viewer().mirrorSelection).not.toHaveBeenCalled();
        });
    });

    describe("merge result comparison", () => {
        const switchButton = () =>
            [...legend().extension.querySelectorAll("button")].find(
                (button) => button.closest("[hidden]") === null,
            );

        it("says which side the result is compared with and switches to the other", async () => {
            await startDiffPane();
            dispatch(
                highlights("merge-result", "after", false, {
                    against: "incoming",
                    switchTo: "current",
                }),
            );

            expect(legend().extension.textContent).toContain("Result against incoming");
            expect(switchButton()?.textContent).toBe("Compare with current");
            switchButton()?.click();

            expect(posted()).toContainEqual(
                expect.objectContaining({ type: "SwitchMergeComparisonCommand" }),
            );
            expectTypeOf<SwitchMergeComparisonCommand>().toExtend<PostedByDiffMode>();
        });

        it.each<["before" | "after", string]>([
            ["before", "Incoming"],
            ["after", "Result"],
        ])("labels the %s pane with what it shows", async (side, label) => {
            await startDiffPane();

            dispatch(
                highlights("merge-result", side, false, {
                    against: "incoming",
                    switchTo: "current",
                }),
            );

            expect(sideLabel()?.showFilename).toHaveBeenLastCalledWith(label);
        });

        it("names the side without a switch where the comparison cannot switch", async () => {
            await startDiffPane();
            dispatch(
                highlights("merge-result", "after", false, {
                    against: "current",
                }),
            );

            expect(legend().extension.textContent).toContain("Result against current");
            expect(switchButton()).toBeUndefined();
        });

        it.each<DiffOrigin>(["scm", "compare-files"])(
            "shows no comparison on a plain %s diff",
            async (origin) => {
                await startDiffPane();
                dispatch(highlights(origin));

                expect(legend().extension.hidden).toBe(true);
            },
        );

        it("leaves the left pane's half of the bar to the right one", async () => {
            await startDiffPane();
            dispatch(
                highlights("merge-result", "before", false, {
                    against: "incoming",
                    switchTo: "current",
                }),
            );

            expect(legend().extension.hidden).toBe(true);
        });
    });
});

// Type-level spec: the `typecheck` script fails when an expectation breaks.
describe("DiffMode's host channel", () => {
    it("posts the diff pane's commands", () => {
        expectTypeOf<DiffReadyCommand>().toExtend<PostedByDiffMode>();
        expectTypeOf<ViewportChangedCommand>().toExtend<PostedByDiffMode>();
        expectTypeOf<CursorChangedCommand>().toExtend<PostedByDiffMode>();
        expectTypeOf<SwapCompareSidesCommand>().toExtend<PostedByDiffMode>();
        expectTypeOf<ShowElementXmlChangesCommand>().toExtend<PostedByDiffMode>();
        expectTypeOf<DiffSelectionChangedCommand>().toExtend<PostedByDiffMode>();
        expectTypeOf<LogErrorCommand>().toExtend<PostedByDiffMode>();
    });

    it("rejects a command of the BPMN editor", () => {
        expectTypeOf<SyncDocumentCommand>().not.toExtend<PostedByDiffMode>();
    });

    it("rejects a query, which only the host sends", () => {
        expectTypeOf<SyncViewportQuery>().not.toExtend<PostedByDiffMode>();
    });
});
