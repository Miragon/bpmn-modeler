import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type Selection from "diagram-js/lib/features/selection/Selection";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it, vi } from "vitest";

import { dragElement, labelText } from "../testing/editorGestures";
import { nameIn, renameElement, type ShapePosition, shapePositionIn } from "../testing/peerEdits";
import { pause } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * A local canvas edit right before or right after a live-sync peer's change
 * to another element. The page exports 300 ms after the last edit and drops
 * that export once a host update arrives; the host drops a sync made against
 * an older revision.
 */

const MOVED = "Task_ShipOrder";
const RENAMED = "Task_CheckOrder";
const PEER_NAME = "Verify order";
// Past the page's 300 ms sync debounce, the 100 ms import debounce and both latencies.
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

    /** The peer renames `RENAMED`; 50 ms later, inside the page's 100 ms import debounce, `MOVED` moves 10 px down. */
    async function nudgeWhileRenameWaits(): Promise<ShapePosition> {
        if (!webview) throw new Error("No webview is live");
        const { host } = webview;
        const shape = shapeOnCanvas(MOVED);
        const moved = { x: shape.x, y: shape.y + 10 };
        webview.surface.get<Selection>("selection").select(shape);

        host.peerWrite(renameElement(host.text, RENAMED, PEER_NAME));
        await pause(50);
        nudgeSelectionDown();
        return moved;
    }

    async function expectBothEdits(moved: ShapePosition): Promise<void> {
        if (!webview) throw new Error("No webview is live");
        const { host } = webview;
        await vi.waitFor(() => {
            expect(labelText(RENAMED)).toBe(PEER_NAME);
            expect(nameIn(host.text, RENAMED)).toBe(PEER_NAME);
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

    it.fails("keeps a local move that crosses a peer's rename of another element", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);

        // Inside the page's 300 ms sync debounce: the rename's push cancels the export.
        const moved = await moveThenPeerRename(200);

        await expectBothEdits(moved);
    });

    it.fails(
        "keeps a local move made 300 ms before a peer's rename of another element when each message takes 100 ms",
        async () => {
            // A remote extension host: a sync sent after the page's debounce reaches it after the rename.
            webview = await WebviewUnderTest.boot(bootstrap, {
                latency: { hostToWebviewMs: 100, webviewToHostMs: 100 },
            });

            const moved = await moveThenPeerRename(300);

            await expectBothEdits(moved);
        },
    );

    // The page sends the move's sync before the rename's push reaches it, at once or after its
    // debounce, and the sync reaches the host after the rename: the host drops an edit made
    // against an older revision until a crossing edit can be merged.
    it("drops a local move whose sync crosses a peer's rename on its way and shows the peer's text", async () => {
        webview = await WebviewUnderTest.boot(bootstrap, {
            latency: { hostToWebviewMs: 400, webviewToHostMs: 400 },
        });
        const { host } = webview;
        const opened = { x: 400, y: 160 };

        await moveThenPeerRename(50);

        await vi.waitFor(() => {
            expect(host.syncs).toMatchObject([{ outcome: "dropped", documentRevision: 0 }]);
            expect(labelText(RENAMED)).toBe(PEER_NAME);
            expect(shapeOnCanvas(MOVED)).toMatchObject(opened);
        }, SETTLED);
        expect(shapePositionIn(host.text, MOVED)).toEqual(opened);
        expect(host.droppedWrites).toEqual([
            {
                via: "sync",
                documentRevision: 0,
                content: host.syncs[0].content,
                hostText: host.text,
            },
        ]);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });

    it("draws a nudge made while a peer's rename waits for its import at once", async () => {
        webview = await WebviewUnderTest.boot(bootstrap);

        const moved = await nudgeWhileRenameWaits();

        expect(shapeOnCanvas(MOVED)).toMatchObject(moved);
        expect(labelText(RENAMED)).toBe("Check order");
        await vi.waitFor(() => expect(labelText(RENAMED)).toBe(PEER_NAME), SETTLED);
        expect(webview.unhandledPageErrors()).toEqual([]);
    });

    // Made against the revision before the rename, the nudge crosses it however fast the page
    // sends: keeping it needs the page to merge a crossing edit with the host's text.
    it.fails(
        "keeps a local move made while a peer's rename of another element waits for its import",
        async () => {
            webview = await WebviewUnderTest.boot(bootstrap);

            const moved = await nudgeWhileRenameWaits();

            await expectBothEdits(moved);
        },
    );
});
