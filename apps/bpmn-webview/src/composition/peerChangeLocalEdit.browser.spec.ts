import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type Selection from "diagram-js/lib/features/selection/Selection";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";

import { dragElement, labelText } from "../testing/editorGestures";
import { peerRenames } from "../testing/peerChange";
import { nameIn, renameElement, type ShapePosition, shapePositionIn } from "../testing/peerEdits";
import { pause } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * A local canvas edit right before or right after a live-sync peer's change
 * to another element. The page sends an edit with its change and imports a
 * peer's push as it arrives, throttled while pushes keep coming; the host
 * merges a sync made against an older revision with the peer's change and
 * pushes the merged text, or drops it where both changed the same lines.
 */

interface LabelModeling {
    updateLabel(element: Shape, label: string): void;
}

const MOVED = "Task_ShipOrder";
const RENAMED = "Task_CheckOrder";
const PEER_NAME = "Verify order";
const SECOND_PEER_NAME = "Verify the order";
// Past the page's import throttle and both latencies.
const SETTLED = { timeout: 2000, interval: 20 };

/**
 * Runs a callback a fixed time after the page saw the pointer released, timed
 * from the release event itself in the capture phase, so the delay starts when
 * diagram-js ends the drag. Create it after the boot: the webview's dispose
 * removes its listener.
 */
class PointerReleaseClock {
    private readonly afterRelease: Array<() => void> = [];

    constructor() {
        window.addEventListener(
            "pointerup",
            () => {
                for (const run of this.afterRelease.splice(0)) run();
            },
            true,
        );
    }

    afterNextRelease(delayMs: number, run: () => void): void {
        this.afterRelease.push(() => setTimeout(run, delayMs));
    }
}

/**
 * Shift+ArrowDown dispatched in the page: diagram-js moves the selection
 * 10 px at once, with no round trip to the browser driver whose delay would
 * shift the edit past the import.
 */
function nudgeSelectionDown(): void {
    const canvas = document.querySelector<SVGSVGElement>("#js-canvas .djs-container > svg");
    if (!canvas) throw new Error("The canvas is not on the page");
    canvas.focus();
    canvas.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", shiftKey: true, bubbles: true }),
    );
}

describe("a local move and a peer's rename of another element", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        webview?.dispose();
        webview = undefined;
    });

    function shapeOnCanvas(elementId: string): Shape {
        if (!webview) throw new Error("No webview is live");
        return webview.surface.get<ElementRegistry>("elementRegistry").get(elementId) as Shape;
    }

    /** Drags `MOVED` down and lets the peer rename `RENAMED` `peerDelayMs` after the release. */
    async function moveThenPeerRename(peerDelayMs: number): Promise<ShapePosition> {
        if (!webview) throw new Error("No webview is live");
        const { host } = webview;
        const clock = new PointerReleaseClock();
        const moved = { x: Number.NaN, y: Number.NaN };
        const peerWritten = new Promise<void>((resolve) => {
            clock.afterNextRelease(peerDelayMs, () => {
                const shape = shapeOnCanvas(MOVED);
                Object.assign(moved, { x: shape.x, y: shape.y });
                host.peerWrite(renameElement(host.text, RENAMED, PEER_NAME));
                resolve();
            });
        });
        await dragElement(MOVED, { dx: 0, dy: 120 });
        await peerWritten;
        return moved;
    }

    /** Selects `MOVED` and moves it 10 px down; the position it should end up at. */
    function nudgeMoved(): ShapePosition {
        if (!webview) throw new Error("No webview is live");
        const shape = shapeOnCanvas(MOVED);
        webview.surface.get<Selection>("selection").select(shape);
        const moved = { x: shape.x, y: shape.y + 10 };
        nudgeSelectionDown();
        return moved;
    }

    /**
     * The peer renames `RENAMED` twice. The page imports the first push on
     * arrival; the second waits for the import throttle's window, and `MOVED`
     * moves 10 px down inside that wait.
     */
    async function nudgeWhileSecondRenameWaits(): Promise<ShapePosition> {
        if (!webview) throw new Error("No webview is live");
        const { host } = webview;
        await peerRenames(webview, RENAMED, PEER_NAME);

        host.peerWrite(renameElement(host.text, RENAMED, SECOND_PEER_NAME));
        await pause(20);
        return nudgeMoved();
    }

    /** Counts the page's finished imports from now on. */
    function countImports(): { readonly count: number } {
        if (!webview) throw new Error("No webview is live");
        const imports = { count: 0 };
        webview.surface.get<EventBus>("eventBus").on("import.done", () => imports.count++);
        return imports;
    }

    async function expectBothEdits(moved: ShapePosition, peerName = PEER_NAME): Promise<void> {
        if (!webview) throw new Error("No webview is live");
        const { host } = webview;
        await vi.waitFor(() => {
            expect(labelText(RENAMED)).toBe(peerName);
            expect(nameIn(host.text, RENAMED)).toBe(peerName);
            expect(shapePositionIn(host.text, MOVED)).toEqual(moved);
            expect(shapeOnCanvas(MOVED)).toMatchObject(moved);
        }, SETTLED);
    }

    it("keeps a local move whose sync the host accepted before the peer's rename", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);

        const moved = await moveThenPeerRename(600);

        await expectBothEdits(moved);
        expect(webview.host.syncs).toMatchObject([{ outcome: "accepted", documentRevision: 0 }]);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });

    it("keeps a local move that crosses a peer's rename of another element", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);

        // The move went out with its change, before the rename's push reached the page.
        const moved = await moveThenPeerRename(200);

        await expectBothEdits(moved);
        expect(webview.host.syncs).toMatchObject([{ outcome: "accepted", documentRevision: 0 }]);
    });

    it("keeps a local move made 300 ms before a peer's rename of another element when each message takes 100 ms", async () => {
        // A remote extension host: the move's sync reaches it before the rename.
        webview = await WebviewUnderTest.boot(bootstrap, {
            latency: { hostToWebviewMs: 100, webviewToHostMs: 100 },
        });

        const moved = await moveThenPeerRename(300);

        await expectBothEdits(moved);
    });

    // The page sends the move's sync before the rename's push reaches it, and the sync reaches
    // the host after the rename: the host merges it into the renamed text and pushes the result.
    it("keeps a local move whose sync crosses a peer's rename on its way, with the merged text in the document", async () => {
        webview = await WebviewUnderTest.boot(bootstrap, {
            latency: { hostToWebviewMs: 400, webviewToHostMs: 400 },
        });
        const { host, surface } = webview;
        surface.get<Selection>("selection").select(shapeOnCanvas(MOVED));
        const imports = countImports();

        const moved = await moveThenPeerRename(50);

        await expectBothEdits(moved);
        expect(host.syncs).toMatchObject([{ outcome: "merged", documentRevision: 0 }]);
        expect(host.revision).toBe(2);
        expect(host.droppedWrites).toEqual([]);
        // The rename's push and the merged text's push, each imported keeping the selection.
        await vi.waitFor(() => expect(imports.count).toBe(2), SETTLED);
        expect(
            surface
                .get<Selection>("selection")
                .get()
                .map((shape) => shape.id),
        ).toEqual([MOVED]);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });

    // Both rename one element: the host keeps the peer's name and drops the local edit.
    it("drops a local rename whose sync crosses a peer's rename of the same element and shows the peer's name", async () => {
        webview = await WebviewUnderTest.boot(bootstrap, {
            latency: { hostToWebviewMs: 400, webviewToHostMs: 400 },
        });
        const { host, surface } = webview;

        surface
            .get<LabelModeling>("modeling")
            .updateLabel(shapeOnCanvas(RENAMED), "Check the order");
        await pause(50);
        host.peerWrite(renameElement(host.text, RENAMED, PEER_NAME));

        await vi.waitFor(() => {
            expect(host.syncs).toMatchObject([{ outcome: "dropped", documentRevision: 0 }]);
            expect(labelText(RENAMED)).toBe(PEER_NAME);
        }, SETTLED);
        expect(nameIn(host.text, RENAMED)).toBe(PEER_NAME);
        expect(host.revision).toBe(1);
        expect(host.droppedWrites).toMatchObject([
            { via: "sync", documentRevision: 0, reason: "sameLines", hostRevision: 1 },
        ]);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });

    it("keeps a local nudge made right after a peer's rename of another element: the page imported it on arrival", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;

        host.peerWrite(renameElement(host.text, RENAMED, PEER_NAME));
        await pause(50);
        const moved = nudgeMoved();

        await expectBothEdits(moved);
        expect(host.syncs).toMatchObject([{ outcome: "accepted", documentRevision: 1 }]);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });

    it("draws a nudge made while a peer's second rename waits for its throttled import at once", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);

        const moved = await nudgeWhileSecondRenameWaits();

        expect(shapeOnCanvas(MOVED)).toMatchObject(moved);
        expect(labelText(RENAMED)).toBe(PEER_NAME);
        await vi.waitFor(() => expect(labelText(RENAMED)).toBe(SECOND_PEER_NAME), SETTLED);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });

    // The page sends the nudge at the revision it shows; the host is a revision further and
    // merges it with the second rename, which the page then shows with the nudge.
    it("sends a nudge made while a throttled import waits at the revision the page shows, and the host merges it", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);
        const { host } = webview;

        const moved = await nudgeWhileSecondRenameWaits();

        await vi.waitFor(() => {
            expect(host.syncs).toMatchObject([{ outcome: "merged", documentRevision: 1 }]);
            expect(labelText(RENAMED)).toBe(SECOND_PEER_NAME);
            expect(shapeOnCanvas(MOVED)).toMatchObject(moved);
        }, SETTLED);
        expect(host.revision).toBe(3);
        expect(host.droppedWrites).toEqual([]);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });

    // Made against the revision before the second rename, the nudge crosses it however fast the
    // page sends: the host keeps it by merging it with the rename.
    it("keeps a local move made while a peer's rename of another element waits for its throttled import", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);

        const moved = await nudgeWhileSecondRenameWaits();

        await expectBothEdits(moved, SECOND_PEER_NAME);
    });
});
