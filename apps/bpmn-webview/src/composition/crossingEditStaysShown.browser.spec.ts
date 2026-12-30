import { CROSSING_HOLD_MS, IMPORT_THROTTLE_MIN_MS } from "@miragon/bpmn-modeler-editor-chrome";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";

import { labelText, selectElement, typeIntoPropertiesField } from "../testing/editorGestures";
import { NOTICE_DELAY_MS } from "../testing/noticeFold";
import { onTextTaken, peerRenames } from "../testing/peerChange";
import { nameIn, renameElement } from "../testing/peerEdits";
import { pause, settle, untilSyncsSettle } from "../testing/syncTiming";
import { type BootWebviewOptions, WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * A local edit that crosses a peer's change, as the user sees it: the edit
 * stays on the canvas while the host merges the two, and a save while a
 * peer's text waits holds what the user typed.
 */

interface CanvasModeling {
    updateLabel(element: Shape, label: string): void;
    removeShape(shape: Shape): void;
}

const MINE = "Task_ShipOrder";
const THEIRS = "Task_CheckOrder";
const MY_NAME = "Dispatch order";
const PEER_NAME = "Verify order";
// The edit is on its way when the peer writes, and the page hears of the peer's change before the merge.
const CROSSING = { latency: { hostToWebviewMs: 100, webviewToHostMs: 300 } };
const EDIT_TO_PEER_WRITE_MS = 50;

describe("a local edit that crosses a peer's change", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        const unhandledPageErrors = webview?.unhandledPageErrors() ?? [];
        webview?.dispose();
        webview = undefined;
        expect(unhandledPageErrors).toEqual([]);
    });

    interface TextTaken {
        readonly at: number;
        readonly edited: boolean;
    }

    /** Boots a page and records with each text it takes whether the canvas shows the edit then. */
    async function boot(editShown: () => boolean, options: BootWebviewOptions = {}) {
        const live = await WebviewUnderTest.boot(bootstrap, options);
        webview = live;
        const taken: TextTaken[] = [];
        onTextTaken(live.surface, () => taken.push({ at: performance.now(), edited: editShown() }));
        return {
            host: live.host,
            taken,
            modeling: live.surface.get<CanvasModeling>("modeling"),
            shape: (id: string) =>
                live.surface.get<ElementRegistry>("elementRegistry").get(id) as Shape,
        };
    }

    function peerRename(name = PEER_NAME, elementId = THEIRS): void {
        if (!webview) throw new Error("No webview is live");
        webview.host.peerWrite(renameElement(webview.host.text, elementId, name));
    }

    function markedElements(): string[] {
        return [
            ...document.querySelectorAll<SVGElement>("#js-canvas .djs-element.outside-change"),
        ].map((element) => element.dataset.elementId ?? "");
    }

    const isRenamed = () => labelText(MINE) === MY_NAME;

    it("keeps a rename on the canvas and marks only the peer's element", async () => {
        const { host, taken, modeling, shape } = await boot(isRenamed, CROSSING);

        modeling.updateLabel(shape(MINE), MY_NAME);
        await pause(EDIT_TO_PEER_WRITE_MS);
        peerRename();
        await untilSyncsSettle(webview!);

        expect(host.syncs).toMatchObject([{ outcome: "merged" }]);
        expect(taken).toMatchObject([{ edited: true }]);
        expect([labelText(MINE), labelText(THEIRS)]).toEqual([MY_NAME, PEER_NAME]);
        expect(markedElements()).toEqual([THEIRS]);
    });

    it("keeps a deleted task off the canvas and marks only the peer's element", async () => {
        const isDeleted = () => !document.querySelector(`#js-canvas [data-element-id="${MINE}"]`);
        const { host, taken, modeling, shape } = await boot(isDeleted, CROSSING);

        modeling.removeShape(shape(MINE));
        await pause(EDIT_TO_PEER_WRITE_MS);
        peerRename();
        await untilSyncsSettle(webview!);

        expect(host.syncs).toMatchObject([{ outcome: "merged" }]);
        expect(taken).toMatchObject([{ edited: true }]);
        expect(labelText(THEIRS)).toBe(PEER_NAME);
        expect(markedElements()).toEqual([THEIRS]);
    });

    it("keeps the part of an edit that the host merges, and shows the peer's value for the rest", async () => {
        const { host, taken, modeling, shape } = await boot(isRenamed, CROSSING);

        // One sync carries both renames; the peer renames the second task too.
        modeling.updateLabel(shape(MINE), MY_NAME);
        modeling.updateLabel(shape(THEIRS), "Inspect order");
        await pause(EDIT_TO_PEER_WRITE_MS);
        peerRename();
        await untilSyncsSettle(webview!);

        expect(host.droppedWrites).toMatchObject([{ via: "sync" }]);
        expect(taken).toMatchObject([{ edited: true }]);
        expect([labelText(MINE), labelText(THEIRS)]).toEqual([MY_NAME, PEER_NAME]);
        expect(markedElements()).toEqual([THEIRS]);
    });

    it("shows the peer's value of an element both renamed once, with one notice", async () => {
        const { host, taken, modeling, shape } = await boot(isRenamed, CROSSING);

        modeling.updateLabel(shape(MINE), MY_NAME);
        await pause(EDIT_TO_PEER_WRITE_MS);
        peerRename(PEER_NAME, MINE);
        await untilSyncsSettle(webview!);
        await pause(NOTICE_DELAY_MS);

        expect(host.syncs).toMatchObject([{ outcome: "dropped" }]);
        expect(taken).toHaveLength(1);
        expect(labelText(MINE)).toBe(PEER_NAME);
        expect(host.notices).toHaveLength(1);
    });

    it("shows the peer's change at the limit of a slow merge, and the merge as it arrives", async () => {
        const { host, taken, modeling, shape } = await boot(isRenamed);
        const deliverEdit = host.holdPageWrites();

        modeling.updateLabel(shape(MINE), MY_NAME);
        await pause(EDIT_TO_PEER_WRITE_MS);
        const writtenAt = performance.now();
        peerRename();
        await vi.waitFor(() => expect(taken).toHaveLength(1), {
            timeout: CROSSING_HOLD_MS + 1_000,
            interval: 5,
        });
        deliverEdit();
        await vi.waitFor(() => expect(taken).toHaveLength(2), { timeout: 1_000 });

        expect(taken).toMatchObject([{ edited: false }, { edited: true }]);
        expect(taken[0].at - writtenAt).toBeGreaterThanOrEqual(CROSSING_HOLD_MS - 5);
        expect(taken[1].at - taken[0].at).toBeLessThan(IMPORT_THROTTLE_MIN_MS);
        expect([labelText(MINE), labelText(THEIRS)]).toEqual([MY_NAME, PEER_NAME]);
    });

    it.each<{ name: string; edit(modeling: CanvasModeling, shape: (id: string) => Shape): void }>([
        { name: "a rename", edit: (modeling, shape) => modeling.updateLabel(shape(MINE), MY_NAME) },
        { name: "a delete", edit: (modeling, shape) => modeling.removeShape(shape(MINE)) },
        {
            name: "an edit the host merges in part",
            edit: (modeling, shape) => {
                modeling.updateLabel(shape(MINE), MY_NAME);
                modeling.updateLabel(shape(THEIRS), "Inspect order");
            },
        },
    ])(
        "marks only the peer's element when the merge of $name outlasts the limit",
        async ({ edit }) => {
            const { host, taken, modeling, shape } = await boot(() => true);
            const deliverEdit = host.holdPageWrites();

            edit(modeling, shape);
            await pause(EDIT_TO_PEER_WRITE_MS);
            peerRename();
            await vi.waitFor(() => expect(taken).toHaveLength(1), {
                timeout: CROSSING_HOLD_MS + 1_000,
            });
            await vi.waitFor(() => expect(markedElements()).toContain(THEIRS));
            const markedByPeerText = markedElements();
            deliverEdit();
            await untilSyncsSettle(webview!);

            expect(taken).toHaveLength(2);
            expect(labelText(THEIRS)).toBe(PEER_NAME);
            expect([markedByPeerText, markedElements()]).toEqual([[THEIRS], [THEIRS]]);
            expect(document.querySelectorAll("#js-canvas .outside-change-ghost")).toHaveLength(0);
        },
    );

    it("marks an edit of mine that a peer sets back after a slow merge", async () => {
        const { host, taken, modeling, shape } = await boot(isRenamed);
        const myOldName = nameIn(host.text, MINE)!;
        const deliverEdit = host.holdPageWrites();
        modeling.updateLabel(shape(MINE), MY_NAME);
        await pause(EDIT_TO_PEER_WRITE_MS);
        peerRename();
        await vi.waitFor(() => expect(taken).toHaveLength(1), {
            timeout: CROSSING_HOLD_MS + 1_000,
        });
        deliverEdit();
        await untilSyncsSettle(webview!);

        peerRename(myOldName, MINE);
        await untilSyncsSettle(webview!);

        expect(labelText(MINE)).toBe(myOldName);
        expect(markedElements().sort()).toEqual([THEIRS, MINE].sort());
    });

    it("shows a stream of peer changes within the limit, however steadily the user edits", async () => {
        const { host, taken, modeling, shape } = await boot(() => true, {
            latency: { hostToWebviewMs: 20, webviewToHostMs: 200 },
        });
        const startedAt = performance.now();

        for (let round = 0; performance.now() - startedAt < 3 * CROSSING_HOLD_MS; round++) {
            modeling.updateLabel(shape(MINE), `${MY_NAME} ${round}`);
            if (round % 2 === 0) peerRename(`${PEER_NAME} ${round}`);
            await pause(100);
        }
        const gaps = taken.map(({ at }, index) => at - (taken[index - 1]?.at ?? startedAt));
        await untilSyncsSettle(webview!);

        expect(taken.length).toBeGreaterThanOrEqual(2);
        // The hold ends at the limit; a push that came just after the import before waits a little more.
        expect(Math.max(...gaps)).toBeLessThan(CROSSING_HOLD_MS + 600);
        expect(labelText(THEIRS)).toBe(nameIn(host.text, THEIRS));
        expect(labelText(MINE)).toBe(nameIn(host.text, MINE));
    });

    it("saves a name typed while a peer's second change waits for its import", async () => {
        const { host } = await boot(isRenamed);
        await selectElement(MINE);
        await typeIntoPropertiesField("name", MY_NAME);
        await peerRenames(webview!, THEIRS, "Check the order");
        await vi.waitFor(() =>
            expect(
                document.querySelector<HTMLInputElement>("#bio-properties-panel-name")?.value,
            ).toBe(MY_NAME),
        );

        peerRename();
        const flush = await host.saveFlush();

        expect(flush).toMatchObject({ status: "host-updated", decision: "keepHostDocument" });
        expect(host.isDirty).toBe(false);
        expect(nameIn(host.text, MINE)).toBe(MY_NAME);
        expect(nameIn(host.text, THEIRS)).toBe(PEER_NAME);
        await settle();
        await vi.waitFor(
            () => expect([labelText(MINE), labelText(THEIRS)]).toEqual([MY_NAME, PEER_NAME]),
            { timeout: 2_000 },
        );
    });
});
