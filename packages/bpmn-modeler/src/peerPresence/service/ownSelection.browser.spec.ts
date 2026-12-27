import "../../styles/default.css";
import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import type Modeling from "bpmn-js/lib/features/modeling/Modeling";
import type Selection from "diagram-js/lib/features/selection/Selection";
import { afterEach, describe, expect, it } from "vitest";

import { NESTED_POOL_XML } from "../../__fixtures__/peerPatchXml";
import { createDesigner } from "../../composition/createDesigner";
import { createModeler } from "../../composition/createModeler";
import { createViewer } from "../../composition/createViewer";
import type { ViewState } from "../../kernel/domain/viewState";
import { mountWithPanel, removeMounts, settleObserver } from "../../testing/surfaceMount";
import { peerPresenceOf } from "./peerPresenceAccessor";

interface Dragging {
    move(event: MouseEvent): void;
    end(): void;
}

interface Move {
    start(event: MouseEvent, element: Shape, activate: boolean): void;
}

interface Surface {
    getService<T>(name: string): T;
    loadDiagram(xml: string): Promise<unknown>;
    captureViewState(): ViewState;
    applyViewState(state: ViewState): void;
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

/** Longer than any selection takes to settle. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 200));

/** A surface with the diagram open, and every selection it reported since. */
async function open(build: (typeof SURFACES)[number]["build"] = SURFACES[2]!.build) {
    const surface = (await build(mountWithPanel(1200, 700))) as unknown as Surface;
    surfaces.push(surface);
    const reported: string[][] = [];
    const stop = peerPresenceOf(surface)!.onSelection((ids) => reported.push(ids));
    await surface.loadDiagram(NESTED_POOL_XML);
    await settled();
    return { surface, reported, stop };
}

const element = (surface: Surface, id: string): Shape =>
    surface.getService<ElementRegistry>("elementRegistry").get(id) as Shape;

const select = (surface: Surface, ...ids: string[]): void =>
    surface.getService<Selection>("selection").select(ids.map((id) => element(surface, id)));

describe.each(SURFACES)("the own selection in $name", ({ build }) => {
    it("is reported once the diagram is there and on each change", async () => {
        const { surface, reported } = await open(build);
        expect(reported).toEqual([[]]);

        select(surface, "Task_1", "Flow_4");
        await settled();
        select(surface);
        await settled();

        expect(reported).toEqual([[], ["Task_1", "Flow_4"], []]);
    });

    it("is not reported empty in between when a re-import keeps it", async () => {
        const { surface, reported } = await open(build);
        select(surface, "Task_1");
        await settled();

        const view = surface.captureViewState();
        await surface.loadDiagram(NESTED_POOL_XML.replace('name="First"', 'name="One"'));
        surface.applyViewState(view);
        await settled();

        expect(reported).toEqual([[], ["Task_1"]]);
    });
});

describe("the own selection", () => {
    it("names a label's element, once when both are selected", async () => {
        const { surface, reported } = await open();
        select(surface, "Start_1_label", "Start_1");
        await settled();
        expect(reported.at(-1)).toEqual(["Start_1"]);
    });

    it("names what is selected in an opened sub-process, never the plane", async () => {
        const { surface, reported } = await open();
        const canvas = surface.getService<Canvas>("canvas");
        const plane = canvas.findRoot("Collapsed_1_plane") as Shape;
        canvas.setRootElement(plane as never);
        surface.getService<Selection>("selection").select([plane, element(surface, "Task_C")]);
        await settled();
        expect(reported.at(-1)).toEqual(["Task_C"]);
    });

    it("is reported once for changes in quick succession", async () => {
        const { surface, reported } = await open();
        select(surface, "Task_1");
        select(surface);
        select(surface, "Task_2");
        await settled();
        expect(reported).toEqual([[], ["Task_2"]]);
    });

    it("follows an element that gets another id", async () => {
        const { surface, reported } = await open();
        select(surface, "Task_1");
        await settled();
        surface
            .getService<Modeling>("modeling")
            .updateProperties(element(surface, "Task_1") as never, { id: "Task_Renamed" });
        await settled();
        expect(reported.at(-1)).toEqual(["Task_Renamed"]);
    });

    it("drops an element that is deleted", async () => {
        const { surface, reported } = await open();
        select(surface, "Task_1", "Task_2");
        await settled();
        surface.getService<Modeling>("modeling").removeShape(element(surface, "Task_2") as never);
        await settled();
        expect(reported.at(-1)).toEqual(["Task_1"]);
    });

    it("stays reported while an element is dragged, which clears the selection until the drop", async () => {
        const { surface, reported } = await open();
        select(surface, "Task_1");
        await settled();
        const dragging = surface.getService<Dragging>("dragging");
        const task = element(surface, "Task_1");
        const press = new MouseEvent("mousedown", { clientX: 300, clientY: 300 });
        const target = surface.getService<ElementRegistry>("elementRegistry").getGraphics(task);
        Object.defineProperty(press, "target", { value: target });
        surface.getService<Move>("move").start(press, task, false);
        dragging.move(new MouseEvent("mousemove", { clientX: 340, clientY: 300 }));
        expect(surface.getService<Selection>("selection").get()).toEqual([]);
        await settled();
        dragging.end();
        await settled();

        expect(reported).toEqual([[], ["Task_1"]]);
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
    ])("is not reported once $how, a change just made included", async ({ end }) => {
        const { surface, reported, stop } = await open();
        select(surface, "Task_1");
        end(stop, surface);
        await settled();
        expect(reported).toEqual([[]]);
        expect(stop).not.toThrow();
    });
});
