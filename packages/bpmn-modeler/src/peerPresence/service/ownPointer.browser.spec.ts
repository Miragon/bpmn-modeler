import "../../styles/default.css";
import type Canvas from "diagram-js/lib/core/Canvas";
import type EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, describe, expect, it } from "vitest";

import { NESTED_POOL_XML } from "../../__fixtures__/peerPatchXml";
import { createDesigner } from "../../composition/createDesigner";
import { createModeler } from "../../composition/createModeler";
import { createViewer } from "../../composition/createViewer";
import { mountWithPanel, removeMounts, settleObserver } from "../../testing/surfaceMount";
import { type CanvasPresence, peerPresenceOf } from "./peerPresenceAccessor";

type Pointer = CanvasPresence["cursor"];

interface Surface {
    getService<T>(name: string): T;
    loadDiagram(xml: string): Promise<unknown>;
    destroy(): void;
}

type Mount = ReturnType<typeof mountWithPanel>;

const SURFACES = [
    { name: "View", build: ({ container }: Mount) => createViewer(container) },
    {
        name: "Design",
        build: ({ container, panel }: Mount) =>
            createDesigner(container, { propertiesPanel: { parent: panel } }),
    },
    {
        name: "Implement",
        build: ({ container, panel }: Mount) =>
            createModeler(container, { engine: "c7", propertiesPanel: { parent: panel } }),
    },
];

const surfaces: Surface[] = [];

afterEach(async () => {
    await settleObserver();
    for (const surface of surfaces.splice(0)) surface.destroy();
    removeMounts();
});

/** Longer than a position waits to be reported. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 100));

const canvasOf = (surface: Surface): Canvas => surface.getService<Canvas>("canvas");

const containerOf = (surface: Surface): HTMLElement => canvasOf(surface).getContainer();

/** Moves the pointer to a place on the canvas, in screen pixels from its corner. */
function point(surface: Surface, x: number, y: number): void {
    const { left, top } = containerOf(surface).getBoundingClientRect();
    containerOf(surface)
        .querySelector("svg")!
        .dispatchEvent(
            new PointerEvent("pointermove", {
                clientX: left + x,
                clientY: top + y,
                bubbles: true,
            }),
        );
}

const leave = (surface: Surface): boolean =>
    containerOf(surface).dispatchEvent(new PointerEvent("pointerleave"));

function show(surface: Surface, x: number, y: number, scale = 1): void {
    const { width, height } = containerOf(surface).getBoundingClientRect();
    canvasOf(surface).viewbox({ x, y, width: width / scale, height: height / scale });
}

/** Opens the text and scrolls it to (0, 0), unzoomed, once the first fit has placed the view. */
async function loadAtOrigin(surface: Surface, xml = NESTED_POOL_XML): Promise<void> {
    await surface.loadDiagram(xml);
    await settled();
    show(surface, 0, 0);
    await settled();
}

/** A surface whose view starts at (0, 0), unzoomed, and every pointer it reported since. */
async function open({ build = SURFACES[0]!.build, load = true } = {}) {
    const surface = (await build(mountWithPanel(1200, 700))) as unknown as Surface;
    surfaces.push(surface);
    const reported: Pointer[] = [];
    const stop = peerPresenceOf(surface)!.onPointer((pointer) => reported.push(pointer));
    if (load) {
        await loadAtOrigin(surface);
    }
    return { surface, reported, stop };
}

function openPlane(surface: Surface, id: string): void {
    const canvas = canvasOf(surface);
    canvas.setRootElement(canvas.findRoot(id) as never);
}

describe.each(SURFACES)("the own pointer in $name", ({ build }) => {
    it("is reported in the diagram's coordinates, and as none once it leaves", async () => {
        const { surface, reported } = await open({ build });
        expect(reported).toEqual([]);

        point(surface, 30, 40);
        await settled();
        show(surface, 100, 50, 0.5);
        await settled();
        leave(surface);

        expect(reported).toEqual([{ x: 30, y: 40 }, { x: 160, y: 130 }, null]);
    });
});

describe("the own pointer", () => {
    it("is reported at once, then no more often than every 33 ms, with its last place", async () => {
        const { surface, reported } = await open();
        for (let x = 1; x <= 20; x++) point(surface, x, 0);
        expect(reported).toEqual([{ x: 1, y: 0 }]);
        await settled();
        expect(reported).toEqual([
            { x: 1, y: 0 },
            { x: 20, y: 0 },
        ]);
    });

    it("is gone at once when it leaves, and no waiting move brings it back", async () => {
        const { surface, reported } = await open();
        point(surface, 1, 0);
        point(surface, 2, 0);
        leave(surface);
        expect(reported).toEqual([{ x: 1, y: 0 }, null]);
        await settled();
        expect(reported).toHaveLength(2);
    });

    it("is not reported again while it rests", async () => {
        const { surface, reported } = await open();
        point(surface, 10, 10);
        await settled();
        point(surface, 10, 10);
        await settled();
        expect(reported).toEqual([{ x: 10, y: 10 }]);
    });

    it("is none on a sub-process plane, and comes back with the root view", async () => {
        const { surface, reported } = await open();
        const top = canvasOf(surface).getRootElement().id;
        point(surface, 10, 10);
        await settled();

        openPlane(surface, "Collapsed_1_plane");
        await settled();
        point(surface, 20, 20);
        await settled();
        expect(reported).toEqual([{ x: 10, y: 10 }, null]);

        openPlane(surface, top);
        await settled();
        expect(reported.at(-1)).not.toBeNull();
    });

    it("is none before the first import, which it does not disturb", async () => {
        const { surface, reported } = await open({ load: false });
        point(surface, 10, 10);
        await settled();
        expect(reported).toEqual([]);

        await loadAtOrigin(surface);
        expect(canvasOf(surface).getRootElement().id).toBe("Collaboration_1");
        expect(reported.at(-1)).toEqual({ x: 10, y: 10 });
    });

    it("does not vanish in between when a re-import draws the diagram anew", async () => {
        const { surface, reported } = await open();
        point(surface, 10, 10);
        await settled();
        await loadAtOrigin(surface, NESTED_POOL_XML.replace('name="First"', 'name="One"'));
        expect(reported).not.toContain(null);
        expect(reported.at(-1)).toEqual({ x: 10, y: 10 });
    });

    it("is none once an import failed and left no diagram", async () => {
        const { surface, reported } = await open();
        point(surface, 10, 10);
        await settled();
        surface.getService<EventBus>("eventBus").once("import.render.start", () => {
            throw new Error("cannot be drawn");
        });
        await surface.loadDiagram(NESTED_POOL_XML).catch(() => undefined);
        await settled();
        expect(reported.at(-1)).toBeNull();
    });

    it("is found by a listener that comes after the import", async () => {
        const { surface } = await open();
        const reported: Pointer[] = [];
        peerPresenceOf(surface)!.onPointer((pointer) => reported.push(pointer));
        point(surface, 10, 10);
        expect(reported).toEqual([{ x: 10, y: 10 }]);
    });

    it("is followed no more on a surface that is gone, as a mode switch leaves behind", async () => {
        const { surface } = await open();
        const presence = peerPresenceOf(surface)!;
        surfaces.splice(0);
        surface.destroy();
        expect(() => presence.onPointer(() => undefined)()).not.toThrow();
    });

    it.each([
        { how: "the caller stops", end: (stop: () => void, _surface: Surface) => stop() },
        {
            how: "the surface is destroyed",
            end: (_stop: () => void, surface: Surface) => {
                surfaces.splice(0);
                surface.destroy();
            },
        },
    ])("is not reported once $how, a waiting move included", async ({ end }) => {
        const { surface, reported, stop } = await open();
        const container = containerOf(surface);
        point(surface, 1, 0);
        point(surface, 2, 0);
        end(stop, surface);
        await settled();
        container.dispatchEvent(new PointerEvent("pointermove", { clientX: 50, clientY: 50 }));
        container.dispatchEvent(new PointerEvent("pointerleave"));
        await settled();
        expect(reported).toEqual([{ x: 1, y: 0 }]);
        expect(stop).not.toThrow();
    });
});
