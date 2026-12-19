import { describe, expect, expectTypeOf, it } from "vitest";

import type { ApplyDmnDiffHighlightsQuery, DmnDiffView } from "@miragon/bpmn-modeler-shared";
import type { DmnDiffResult } from "@miragon/dmn-modeler-diff";

import { createTestHost, FakeDiffPaneHandle } from "../../testing";
import { DiffPaneStore } from "./DiffPaneStore";
import { DiffSession } from "./DiffSession";
import { DmnDiffService } from "./DmnDiffService";

const DMN = (inputs: string, shapes: string) => `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" xmlns:dmndi="https://www.omg.org/spec/DMN/20191111/DMNDI/" xmlns:dc="http://www.omg.org/spec/DMN/20180521/DC/" id="Definitions_1" name="Shipping" namespace="http://camunda.org/schema/1.0/dmn">
  ${inputs}
  <dmndi:DMNDI><dmndi:DMNDiagram id="DRD_1">${shapes}</dmndi:DMNDiagram></dmndi:DMNDI>
</definitions>`;
const shape = (id: string, x: number) =>
    `<dmndi:DMNShape id="Shape_${id}" dmnElementRef="${id}"><dc:Bounds height="45" width="125" x="${x}" y="100" /></dmndi:DMNShape>`;

// "Weight" is removed and "Insured" added.
const BEFORE_DMN = DMN(
    '<inputData id="Input_Country" name="Country" /><inputData id="Input_Weight" name="Weight" />',
    shape("Input_Country", 100) + shape("Input_Weight", 300),
);
const AFTER_DMN = DMN(
    '<inputData id="Input_Country" name="Country" /><inputData id="Input_Insured" name="Insured" />',
    shape("Input_Country", 100) + shape("Input_Insured", 300),
);

const LEFT = "file:///repo/shipping-v1.dmn";
const RIGHT = "file:///repo/shipping-v2.dmn";

function createService() {
    const { notifier, settings } = createTestHost();
    const store = new DiffPaneStore();
    return { service: new DmnDiffService(notifier, settings, store), notifier, store };
}

function attachedPair(store: DiffPaneStore, beforeText = BEFORE_DMN, afterText = AFTER_DMN) {
    const session = store.registerCompareFiles(LEFT, RIGHT);
    const before = new FakeDiffPaneHandle(LEFT, beforeText);
    const after = new FakeDiffPaneHandle(RIGHT, afterText);
    session.attachPane(before);
    session.attachPane(after);
    return { before, after };
}

const typesOf = (pane: FakeDiffPaneHandle) =>
    pane.posted.map((message) => (message as { type: string }).type);

const highlightsOf = (pane: FakeDiffPaneHandle) =>
    pane.posted.find(
        (message): message is ApplyDmnDiffHighlightsQuery =>
            (message as { type: string }).type === "ApplyDmnDiffHighlightsQuery",
    );

describe("DmnDiffService", () => {
    it("carries exactly the side view the data layer computes", () => {
        expectTypeOf<DmnDiffView>().toEqualTypeOf<DmnDiffResult>();
    });

    it("answers a pane's file request with its DMN", async () => {
        const { service } = createService();
        const pane = new FakeDiffPaneHandle(RIGHT, AFTER_DMN);

        await service.sendViewerFile(pane);

        expect(pane.posted).toStrictEqual([
            expect.objectContaining({ type: "DmnFileQuery", content: AFTER_DMN }),
        ]);
    });

    it("sends the language but no highlights while only one pane is ready", async () => {
        const { service, store } = createService();
        const { before, after } = attachedPair(store);

        await service.markReady(before);

        expect(typesOf(before)).toStrictEqual(["LanguageQuery"]);
        expect(after.posted).toStrictEqual([]);
    });

    it("sends each pane the changes its own version contains once both are ready", async () => {
        const { service, store } = createService();
        const { before, after } = attachedPair(store);

        await service.markReady(before);
        await service.markReady(after);

        expect(highlightsOf(before)).toMatchObject({
            side: "before",
            view: { added: [], removed: ["Input_Weight"], counts: { added: 1, removed: 1 } },
            origin: "compare-files",
            paneFilename: "shipping-v1.dmn",
        });
        expect(highlightsOf(after)).toMatchObject({
            side: "after",
            view: {
                added: ["Input_Insured"],
                removed: [],
                navigationOrder: ["Input_Insured", "Input_Weight"],
            },
            paneFilename: "shipping-v2.dmn",
        });
    });

    it("sends a changed file to its pane again and compares anew once the pane reports ready", async () => {
        const { service, store } = createService();
        const { before, after } = attachedPair(store);
        await service.sendViewerFile(before);
        await service.sendViewerFile(after);
        await service.markReady(before);
        await service.markReady(after);
        before.posted.length = 0;
        after.posted.length = 0;

        after.changeText(BEFORE_DMN);
        await service.followFileChange(RIGHT);

        expect(before.posted).toStrictEqual([]);
        expect(after.posted).toStrictEqual([
            expect.objectContaining({ type: "DmnFileQuery", content: BEFORE_DMN }),
        ]);

        await service.markReady(after);

        expect(highlightsOf(before)?.view.counts).toMatchObject({ added: 0, removed: 0 });
        expect(highlightsOf(after)?.view.counts).toMatchObject({ added: 0, removed: 0 });
    });

    it("leaves a pane that has not reported ready, which is sent its file again when it does", async () => {
        const { service, store } = createService();
        const { after } = attachedPair(store);
        await service.sendViewerFile(after);
        after.changeText(BEFORE_DMN);
        after.posted.length = 0;

        await service.followFileChange(RIGHT);

        expect(after.posted).toStrictEqual([]);
    });

    it("sends the file again instead of comparing when it changed while the pane imported it", async () => {
        const { service, store } = createService();
        const { before, after } = attachedPair(store);
        await service.sendViewerFile(after);
        await service.markReady(before);
        after.changeText(BEFORE_DMN);
        before.posted.length = 0;
        after.posted.length = 0;

        await service.markReady(after);

        expect(typesOf(before)).toStrictEqual([]);
        expect(after.posted).toStrictEqual([
            expect.objectContaining({ type: "DmnFileQuery", content: BEFORE_DMN }),
        ]);

        await service.markReady(after);

        expect(highlightsOf(before)?.view.counts).toMatchObject({ added: 0, removed: 0 });
    });

    it("sends a later change to a pane whose resent file did not import", async () => {
        const { service, store } = createService();
        const { before, after } = attachedPair(store);
        await service.sendViewerFile(after);
        await service.markReady(before);
        after.changeText("<definitions");
        await service.markReady(after);
        after.posted.length = 0;

        after.changeText(BEFORE_DMN);
        await service.followFileChange(RIGHT);

        expect(after.posted).toStrictEqual([
            expect.objectContaining({ type: "DmnFileQuery", content: BEFORE_DMN }),
        ]);
    });

    it("sends nothing to a pane that has its document's text already", async () => {
        const { service, store } = createService();
        const { before, after } = attachedPair(store);
        await service.sendViewerFile(after);
        await service.markReady(before);
        await service.markReady(after);
        after.posted.length = 0;

        await service.followFileChange(RIGHT);

        expect(after.posted).toStrictEqual([]);
    });

    it("tells each pane the Git version it shows, and none where the host tells none", async () => {
        const { service, store } = createService();
        const before = new FakeDiffPaneHandle("git:/repo/shipping.dmn?ref=HEAD", BEFORE_DMN, {
            kind: "ref",
            ref: "HEAD",
        });
        const after = new FakeDiffPaneHandle("git:/repo/shipping.dmn?ref=", AFTER_DMN, {
            kind: "index",
        });
        const scm = DiffSession.forScm(before, after);
        scm.attachPane(before);
        scm.attachPane(after);
        store.index(scm);
        const unversioned = attachedPair(store);

        for (const pane of [before, after, unversioned.before, unversioned.after]) {
            await service.markReady(pane);
        }

        expect(highlightsOf(before)?.paneVersion).toBe("HEAD");
        expect(highlightsOf(after)?.paneVersion).toBe("Index");
        expect(highlightsOf(unversioned.before)).not.toHaveProperty("paneVersion");
        expect(highlightsOf(unversioned.after)).not.toHaveProperty("paneVersion");
    });

    it("tells a pane its version beside a partner whose version the host does not tell", async () => {
        const { service, store } = createService();
        const unnamed = new FakeDiffPaneHandle("gitfs:/repo/shipping.dmn", BEFORE_DMN);
        const workingTree = new FakeDiffPaneHandle("file:///repo/shipping.dmn", AFTER_DMN, {
            kind: "working-tree",
        });
        const scm = DiffSession.forScm(unnamed, workingTree);
        scm.attachPane(unnamed);
        scm.attachPane(workingTree);
        store.index(scm);

        await service.markReady(unnamed);
        await service.markReady(workingTree);

        expect(highlightsOf(unnamed)).toMatchObject({ side: "before" });
        expect(highlightsOf(unnamed)).not.toHaveProperty("paneVersion");
        expect(highlightsOf(workingTree)).toMatchObject({
            side: "after",
            paneVersion: "Working Tree",
        });
    });

    it("logs a version it cannot compare and highlights nothing", async () => {
        const { service, store, notifier } = createService();
        const { before, after } = attachedPair(store, "not a DMN file");

        await service.markReady(before);
        await service.markReady(after);

        expect(notifier.logged("error")).toHaveLength(1);
        expect(highlightsOf(before)).toBeUndefined();
        expect(highlightsOf(after)).toBeUndefined();
    });

    it("opens the view the partner pane opened", async () => {
        const { service, store } = createService();
        const { before, after } = attachedPair(store);

        await service.forwardView(before, "Decision_Shipping");
        await service.forwardView(after, null);

        expect(after.posted).toStrictEqual([
            expect.objectContaining({
                type: "SyncDmnDiffViewQuery",
                elementId: "Decision_Shipping",
            }),
        ]);
        expect(before.posted).toStrictEqual([
            expect.objectContaining({ type: "SyncDmnDiffViewQuery", elementId: null }),
        ]);
    });

    it("scrolls the partner pane's table to the same rule", async () => {
        const { service, store } = createService();
        const { before, after } = attachedPair(store);
        const scroll = { rule: "Rule_3", offset: 12, left: 300 };

        await service.forwardScroll(after, scroll);

        expect(before.posted).toStrictEqual([
            expect.objectContaining({ type: "SyncDmnDiffScrollQuery", scroll }),
        ]);
    });

    it("keeps the partner's viewport and stepper in step", async () => {
        const { service, store } = createService();
        const { before, after } = attachedPair(store);
        const viewport = { x: 1, y: 2, width: 3, height: 4 };

        await service.forwardViewport(before, viewport);
        await service.forwardCursor(before, 2);

        expect(after.posted).toStrictEqual([
            expect.objectContaining({ type: "SyncViewportQuery", viewport }),
            expect.objectContaining({ type: "SyncCursorQuery", index: 2 }),
        ]);
    });

    it("re-sends the language to the panes that are ready", () => {
        const { service, store } = createService();
        const { before, after } = attachedPair(store);
        before.setReady();

        service.rebroadcastLanguage();

        expect(typesOf(before)).toStrictEqual(["LanguageQuery"]);
        expect(after.posted).toStrictEqual([]);
    });
});
