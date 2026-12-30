import "../../styles/default.css";
import "../../styles/themes.css";

import type { Peer } from "@miragon/bpmn-modeler-types";
import type CommandStack from "diagram-js/lib/command/CommandStack";
import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it } from "vitest";

import {
    contrastRatio,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
} from "../../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";
import { NESTED_POOL_XML } from "../../__fixtures__/peerPatchXml";
import { type AnyService, closePairs, type Modeling, Pair } from "../../__fixtures__/peerPair";
import { createDesigner } from "../../composition/createDesigner";
import { createModeler } from "../../composition/createModeler";
import { createViewer } from "../../composition/createViewer";
import { mountWithPanel, removeMounts, settleObserver } from "../../testing/surfaceMount";
import { peerPresenceOf } from "./peerPresenceAccessor";

interface Surface {
    getService<T>(name: string): T;
    loadDiagram(xml: string): Promise<unknown>;
    getDiagramSvg(): Promise<string>;
    exportDiagram(): Promise<string>;
    setTheme(theme: "light" | "dark"): void;
    setContrast(contrast: "normal" | "high"): void;
    destroy(): void;
}

const surfaces: Surface[] = [];

afterEach(async () => {
    await settleObserver();
    for (const surface of surfaces.splice(0)) surface.destroy();
    await closePairs();
    removeMounts();
});

const SURFACES = [
    {
        name: "View",
        build: ({ container }: ReturnType<typeof mountWithPanel>) => createViewer(container),
    },
    {
        name: "Design",
        build: ({ container, panel }: ReturnType<typeof mountWithPanel>) =>
            createDesigner(container, { propertiesPanel: { parent: panel } }),
    },
    {
        name: "Implement",
        build: ({ container, panel }: ReturnType<typeof mountWithPanel>) =>
            createModeler(container, { engine: "c7", propertiesPanel: { parent: panel } }),
    },
] satisfies { name: string; build: unknown }[];

async function open(build: (typeof SURFACES)[number]["build"], load = true): Promise<Surface> {
    const surface = (await build(mountWithPanel(1200, 700))) as unknown as Surface;
    surfaces.push(surface);
    if (load) await surface.loadDiagram(NESTED_POOL_XML);
    return surface;
}

const openViewer = (load = true) => open(SURFACES[0]!.build, load);

const peer = (name: string, selection?: string[], user: Partial<Peer["user"]> = {}): Peer => ({
    clientId: 1,
    user: { name, color: "#0e7490", colorSlot: 1, kind: "agent", ...user },
    ...(selection && { canvas: { cursor: null, selection } }),
});

/** A person with a pointer, under a client id of their own as designIQ gives one. */
const pointing = (
    clientId: number,
    name: string,
    cursor: { x: number; y: number } | null,
    selection: string[] = [],
): Peer => ({
    clientId,
    user: { name, color: "#0e7490", colorSlot: 1, kind: "human" },
    canvas: { cursor, selection },
});

const show = (surface: Pick<Surface, "getService">, ...peers: Peer[]): void =>
    peerPresenceOf(surface)!.show(peers);

const containerOf = (surface: Pick<Surface, "getService">): HTMLElement =>
    surface.getService<Canvas>("canvas").getContainer();

const all = (surface: Pick<Surface, "getService">, selector: string): Element[] => [
    ...containerOf(surface).querySelectorAll(selector),
];

const outlined = (surface: Pick<Surface, "getService">): string[] =>
    all(surface, ".peer-presence-outline").map((outline) => outline.getAttribute("data-peer-on")!);

const named = (surface: Pick<Surface, "getService">): string[] =>
    all(surface, ".peer-presence-name").map(({ textContent }) => textContent!);

const listed = (surface: Pick<Surface, "getService">): string[] =>
    all(surface, ".peer-presence-list li").map(({ textContent }) => textContent!);

/** The names beside a pointer. */
const pointed = (surface: Pick<Surface, "getService">): string[] =>
    all(surface, ".peer-presence-pointer").map(({ textContent }) => textContent!);

/** The names a user can see at an outline. */
const namedAtOutline = (surface: Pick<Surface, "getService">): string[] =>
    all(surface, ".peer-presence-name")
        .filter((name) => getComputedStyle(name).display !== "none")
        .map(({ textContent }) => textContent!);

/** Where on the screen the diagram's point lies. */
function onScreen(surface: Pick<Surface, "getService">, point: { x: number; y: number }) {
    const { x, y, scale } = surface.getService<Canvas>("canvas").viewbox();
    const { left, top } = containerOf(surface).getBoundingClientRect();
    return { x: left + (point.x - x) * scale, y: top + (point.y - y) * scale };
}

const boxOf = (surface: Pick<Surface, "getService">, id: string): number[] => {
    const outline = containerOf(surface).querySelector<SVGPolygonElement>(
        `.peer-presence-outline[data-peer-on="${id}"]`,
    )!;
    const { x, y, width, height } = outline.getBBox();
    return [x, y, width, height];
};

const around = ({ x, y, width, height }: Shape, distance: number): number[] => [
    x - distance,
    y - distance,
    width + 2 * distance,
    height + 2 * distance,
];

const elementOf = (surface: Pick<Surface, "getService">, id: string): Shape =>
    surface.getService<ElementRegistry>("elementRegistry").get(id) as Shape;

function openPlane(surface: Pick<Surface, "getService">, id: string): void {
    const canvas = surface.getService<Canvas>("canvas");
    canvas.setRootElement(canvas.findRoot(id) as never);
}

describe.each(SURFACES)("the presence of others in $name", ({ build }) => {
    it("outlines a peer's shapes and connections and names the peer once", async () => {
        const surface = await open(build);
        show(surface, peer("AI · Claude Code", ["Task_1", "Flow_4", "Unknown_1"]));
        expect(outlined(surface)).toEqual(["Task_1", "Flow_4"]);
        expect(named(surface)).toEqual(["AI · Claude Code"]);
        expect(listed(surface)).toEqual([]);
        expect(boxOf(surface, "Task_1")).toEqual(around(elementOf(surface, "Task_1"), 10));
    });

    it("draws a snapshot that came before the file once it is imported", async () => {
        const surface = await open(build, false);
        show(surface, peer("Ada", ["Task_1"]), peer("Bo"));
        expect(all(surface, "[class^=peer-presence]")).toEqual([]);
        await surface.loadDiagram(NESTED_POOL_XML);
        expect(outlined(surface)).toEqual(["Task_1"]);
        expect(listed(surface)).toEqual(["Bo"]);
    });

    it("exports the same image and text as without peers", async () => {
        const surface = await open(build);
        const before = [await surface.getDiagramSvg(), await surface.exportDiagram()];
        show(
            surface,
            peer("Ada", ["Task_1", "Flow_4", "Pool_1"]),
            peer("Bo"),
            pointing(2, "Cy", { x: 200, y: 150 }),
        );
        expect(outlined(surface)).toHaveLength(3);
        expect(pointed(surface)).toEqual(["Cy"]);
        expect([await surface.getDiagramSvg(), await surface.exportDiagram()]).toEqual(before);
    });
});

describe("a snapshot", () => {
    it("replaces the one before and leaves nothing behind once it is empty", async () => {
        const surface = await openViewer();
        show(surface, peer("Ada", ["Task_1"]), peer("Bo"));
        show(surface, peer("Bo", ["Task_2"]));
        expect(outlined(surface)).toEqual(["Task_2"]);
        expect(named(surface)).toEqual(["Bo"]);
        expect(listed(surface)).toEqual([]);
        show(surface);
        expect(all(surface, "[class^=peer-presence]")).toEqual([]);
    });

    it("nests the outlines of two peers on one element", async () => {
        const surface = await openViewer();
        show(surface, peer("Ada", ["Task_1"]), peer("Bo", ["Task_1"]));
        const boxes = all(surface, ".peer-presence-outline").map(
            (outline) => (outline as SVGPolygonElement).getBBox().width,
        );
        expect(boxes[1]).toBeGreaterThan(boxes[0]!);
        const [first, second] = all(surface, ".peer-presence-name").map((name) =>
            name.getBoundingClientRect(),
        );
        expect(second!.bottom).toBeLessThanOrEqual(first!.top + 2);
        const lines = all(surface, ".peer-presence-outline").map(
            (outline) => outline.getBoundingClientRect().top,
        );
        // No outline runs through a name, the inner peer's included.
        expect(first!.bottom).toBeLessThanOrEqual(Math.min(...lines) + 1);
    });

    it("does nothing after the surface is destroyed", async () => {
        const surface = await openViewer();
        const presence = peerPresenceOf(surface)!;
        presence.show([peer("Ada", ["Task_1"])]);
        surfaces.splice(0);
        surface.destroy();
        expect(() => presence.show([peer("Bo", ["Task_2"])])).not.toThrow();
    });
});

describe("a peer without an outline", () => {
    it.each([
        { name: "it only read the model", selection: [] },
        { name: "it removed what it names", selection: ["Gone_1"] },
        { name: "it names the plane itself", selection: ["Collaboration_1"] },
        { name: "it works on another plane", selection: ["Task_C"] },
    ])("is named in the list when $name", async ({ selection }) => {
        const surface = await openViewer();
        show(surface, peer("Ada", selection));
        expect(outlined(surface)).toEqual([]);
        expect(listed(surface)).toEqual(["Ada"]);
    });

    it("moves between the list and its outline with the plane the user opens", async () => {
        const surface = await openViewer();
        const top = surface.getService<Canvas>("canvas").getRootElement().id;
        show(surface, peer("Ada", ["Task_C"]), peer("Bo", ["Collapsed_1"]));
        openPlane(surface, "Collapsed_1_plane");
        expect(outlined(surface)).toEqual(["Task_C"]);
        expect(listed(surface)).toEqual(["Bo"]);
        openPlane(surface, top);
        expect(outlined(surface)).toEqual(["Collapsed_1"]);
        expect(listed(surface)).toEqual(["Ada"]);
    });

    it("is listed at the top right, below the panel's edge button and before the corners", async () => {
        const surface = await openViewer();
        show(surface, peer("Ada"));
        const list = containerOf(surface).querySelector<HTMLElement>(".peer-presence-list")!;
        const box = list.getBoundingClientRect();
        const canvas = containerOf(surface).getBoundingClientRect();
        expect(canvas.right - box.right).toBe(12);
        // The edge button's 12px inset and 40px height, and the gap below it.
        expect(box.top - canvas.top).toBe(60);
        expect(list.getAttribute("aria-label")).toBe("Also working on this diagram");
        expect(getComputedStyle(list).pointerEvents).toBe("none");
        expect(containerOf(surface).lastElementChild!.getAttribute("data-corner")).toBe(
            "bottom-right",
        );
    });

    it("shows a name as text, never as markup", async () => {
        const surface = await openViewer();
        show(surface, peer("<b>Ada</b>"), peer("<i>Bo</i>", ["Task_1"]));
        expect(listed(surface)).toEqual(["<b>Ada</b>"]);
        expect(named(surface)).toEqual(["<i>Bo</i>"]);
    });
});

describe("the outlines follow the diagram", () => {
    const moveTask: Parameters<Pair["peerText"]>[0] = (modeling, element) =>
        modeling.moveElements([element("Task_1")], { x: 0, y: 30 });

    it("across an edit and its undo, without a step or an import of their own", async () => {
        const pair = await Pair.open();
        const commandStack = pair.service<CommandStack>("commandStack");
        show(pair.local, peer("Ada", ["Task_1"]));
        expect(pair.commandStackChanges).toEqual([]);
        expect(pair.imports).toEqual([]);
        expect(commandStack.canUndo()).toBe(false);

        const before = boxOf(pair.local, "Task_1");
        pair.service<Modeling>("modeling").moveElements([pair.element("Task_1")], { x: 0, y: 30 });
        expect(boxOf(pair.local, "Task_1")).toEqual(around(pair.element("Task_1"), 10));
        commandStack.undo();
        expect(boxOf(pair.local, "Task_1")).toEqual(before);
    });

    it("across an edit that removes the element", async () => {
        const pair = await Pair.open();
        show(pair.local, peer("Ada", ["Task_2"]));
        (pair.service("modeling") as AnyService).removeShape(pair.element("Task_2"));
        expect(outlined(pair.local)).toEqual([]);
        expect(listed(pair.local)).toEqual(["Ada"]);
        pair.service<CommandStack>("commandStack").undo();
        expect(outlined(pair.local)).toEqual(["Task_2"]);
    });

    it.each([
        { how: "patched", text: (xml: string) => xml },
        {
            how: "imported",
            text: (xml: string) =>
                xml.replace("<bpmn:process ", '<bpmn:message id="M_1" name="M" /><bpmn:process '),
        },
    ])("across a co-writer's change that is $how", async ({ how, text }) => {
        const pair = await Pair.open();
        show(pair.local, peer("Ada", ["Task_1", "New_1"]));
        const changed = (await pair.peerText(moveTask)).replaceAll("Task_2", "New_1");
        expect(await pair.reload(text(changed))).toBe(how);
        expect(outlined(pair.local)).toEqual(["Task_1", "New_1"]);
        expect(boxOf(pair.local, "Task_1")).toEqual(around(pair.element("Task_1"), 10));
    });

    it("and the name keeps its size and stays on an outline in view across zoom and scroll", async () => {
        const surface = await openViewer();
        const canvas = surface.getService<Canvas>("canvas");
        show(surface, peer("Ada", ["Start_1", "End_1"]));
        const name = () =>
            containerOf(surface).querySelector(".peer-presence-name")!.getBoundingClientRect();
        canvas.zoom(1);
        await expect.poll(() => name().height).toBeGreaterThan(0);
        const atFull = name().height;
        canvas.zoom(0.5);
        await expect.poll(() => Math.round(name().height)).toBe(Math.round(atFull));

        const end = elementOf(surface, "End_1");
        canvas.viewbox({ x: end.x - 100, y: end.y - 100, width: 300, height: 200 });
        const view = containerOf(surface).getBoundingClientRect();
        await expect.poll(() => name().left >= view.left && name().right <= view.right).toBe(true);
    });
});

describe("a peer's pointer", () => {
    const tipOf = (surface: Surface, index = 0) => {
        const arrow = all(surface, ".peer-presence-arrow")[index]!.getBoundingClientRect();
        return { x: Math.round(arrow.left), y: Math.round(arrow.top) };
    };
    const rounded = ({ x, y }: { x: number; y: number }) => ({
        x: Math.round(x),
        y: Math.round(y),
    });

    async function openInView(): Promise<Surface> {
        const surface = await openViewer();
        // The first fit places the view a moment after the import.
        await new Promise((resolve) => setTimeout(resolve, 200));
        return surface;
    }

    it("stands where the peer points, with the name beside it", async () => {
        const surface = await openInView();
        show(surface, pointing(1, "Ada", { x: 200, y: 150 }), pointing(2, "Bo", { x: 260, y: 90 }));

        expect(pointed(surface)).toEqual(["Ada", "Bo"]);
        expect(tipOf(surface)).toEqual(rounded(onScreen(surface, { x: 200, y: 150 })));
        expect(tipOf(surface, 1)).toEqual(rounded(onScreen(surface, { x: 260, y: 90 })));
    });

    it("keeps its place in the diagram and its size on the screen across zoom and scroll", async () => {
        const surface = await openInView();
        const canvas = surface.getService<Canvas>("canvas");
        show(surface, pointing(1, "Ada", { x: 200, y: 150 }));
        const width = () => all(surface, ".peer-presence-arrow")[0]!.getBoundingClientRect().width;
        const atFull = width();

        canvas.zoom(0.5);
        canvas.scroll({ dx: 40, dy: 30 });

        await expect.poll(width).toBeCloseTo(atFull, 0);
        expect(tipOf(surface)).toEqual(rounded(onScreen(surface, { x: 200, y: 150 })));
    });

    it("moves without drawing an outline or itself anew", async () => {
        const surface = await openInView();
        const bo = peer("Bo", ["Task_2"]);
        show(surface, pointing(2, "Ada", { x: 200, y: 150 }, ["Task_1"]), bo);
        const before = all(surface, ".peer-presence-outline, .peer-presence-pointer");

        show(surface, pointing(2, "Ada", { x: 220, y: 160 }, ["Task_1"]), bo);

        expect(all(surface, ".peer-presence-outline, .peer-presence-pointer")).toEqual(before);
        expect(tipOf(surface)).toEqual(rounded(onScreen(surface, { x: 220, y: 160 })));
    });

    it("goes when it leaves the canvas, and when its peer goes", async () => {
        const surface = await openInView();
        const bo = pointing(2, "Bo", { x: 260, y: 90 });
        show(surface, pointing(1, "Ada", { x: 200, y: 150 }), bo);
        show(surface, pointing(1, "Ada", null), bo);
        expect(pointed(surface)).toEqual(["Bo"]);
        show(surface, pointing(1, "Ada", { x: 200, y: 150 }), bo);
        expect(pointed(surface).toSorted()).toEqual(["Ada", "Bo"]);
        show(surface);
        expect(pointed(surface)).toEqual([]);
    });

    it("takes the name over from the outline as long as the view shows the pointer", async () => {
        const surface = await openInView();
        const { x, y } = elementOf(surface, "Task_1");
        const canvas = surface.getService<Canvas>("canvas");
        show(surface, pointing(1, "Ada", null, ["Task_1"]));
        expect(namedAtOutline(surface)).toEqual(["Ada"]);

        show(surface, pointing(1, "Ada", { x: x + 5, y: y + 5 }, ["Task_1"]));
        expect(namedAtOutline(surface)).toEqual([]);
        expect(pointed(surface)).toEqual(["Ada"]);

        show(surface, pointing(1, "Ada", { x: x + 5000, y }, ["Task_1"]));
        expect(namedAtOutline(surface)).toEqual(["Ada"]);

        canvas.viewbox({ x: x + 4900, y: y - 50, width: 600, height: 350 });
        await expect.poll(() => namedAtOutline(surface)).toEqual([]);
    });

    it("hands the name back to the outline when the canvas gets too narrow for the pointer", async () => {
        const surface = await openInView();
        const { left, width } = containerOf(surface).getBoundingClientRect();
        const { x, scale } = surface.getService<Canvas>("canvas").viewbox();
        const host = containerOf(surface).closest<HTMLElement>("[style*=width]")!;
        expect(host.getBoundingClientRect().left).toBe(left);
        show(surface, pointing(1, "Ada", { x: x + (width - 100) / scale, y: 150 }, ["Task_1"]));
        expect(namedAtOutline(surface)).toEqual([]);

        host.style.width = `${width - 200}px`;
        await expect.poll(() => namedAtOutline(surface)).toEqual(["Ada"]);

        host.style.width = `${width}px`;
        await expect.poll(() => namedAtOutline(surface)).toEqual([]);
    });

    it("leaves the list as it is, or it would flicker with every move", async () => {
        const surface = await openInView();
        show(surface, pointing(1, "Ada", null));
        expect(listed(surface)).toEqual(["Ada"]);
        show(surface, pointing(1, "Ada", { x: 200, y: 150 }));
        expect(listed(surface)).toEqual(["Ada"]);
    });

    it("does not show in a sub-process, whose plane has coordinates of its own", async () => {
        const surface = await openInView();
        const top = surface.getService<Canvas>("canvas").getRootElement().id;
        show(surface, pointing(1, "Ada", { x: 200, y: 150 }, ["Task_C"]));

        openPlane(surface, "Collapsed_1_plane");
        expect(pointed(surface)).toEqual([]);
        show(surface, pointing(1, "Ada", { x: 210, y: 150 }, ["Task_C"]));
        expect(pointed(surface)).toEqual([]);
        expect(namedAtOutline(surface)).toEqual(["Ada"]);

        openPlane(surface, top);
        expect(pointed(surface)).toEqual(["Ada"]);
    });

    it("waits for the first import, and comes back after the next", async () => {
        const surface = await openViewer(false);
        show(surface, pointing(1, "Ada", { x: 200, y: 150 }));
        show(surface, pointing(1, "Ada", { x: 201, y: 150 }));
        expect(all(surface, "[class^=peer-presence]")).toEqual([]);
        await surface.loadDiagram(NESTED_POOL_XML);
        expect(pointed(surface)).toEqual(["Ada"]);
        await surface.loadDiagram(NESTED_POOL_XML.replace('name="First"', 'name="One"'));
        expect(pointed(surface)).toEqual(["Ada"]);
    });

    it("moves nothing after the surface is destroyed", async () => {
        const surface = await openInView();
        const presence = peerPresenceOf(surface)!;
        presence.show([pointing(1, "Ada", { x: 200, y: 150 })]);
        surfaces.splice(0);
        surface.destroy();
        expect(() => presence.show([pointing(1, "Ada", { x: 210, y: 150 })])).not.toThrow();
    });

    it("shows a name as text, never as markup", async () => {
        const surface = await openInView();
        show(surface, pointing(1, "<b>Ada</b>", { x: 200, y: 150 }));
        expect(pointed(surface)).toEqual(["<b>Ada</b>"]);
    });
});

describe("the look of a peer", () => {
    const PALETTE = ["#92610a", "#0e7490", "#29408b", "#0b7a55", "#b0207a", "#cd1839", "#7b3f00"];
    const LOOKS = [
        { theme: "light", contrast: "normal", atLeast: WCAG_AA_NORMAL_TEXT_CONTRAST },
        { theme: "light", contrast: "high", atLeast: 7 },
        { theme: "dark", contrast: "normal", atLeast: WCAG_AA_NORMAL_TEXT_CONTRAST },
        { theme: "dark", contrast: "high", atLeast: 7 },
    ] as const;

    it.each(LOOKS)("reads on the $theme canvas, $contrast contrast", async (look) => {
        const surface = await openViewer();
        surface.setTheme(look.theme);
        surface.setContrast(look.contrast);
        show(
            surface,
            ...PALETTE.map((color, colorSlot) =>
                peer(`P${colorSlot}`, ["Task_1"], { color, colorSlot }),
            ),
            peer("None", ["Task_1"], { color: "#6b6666", colorSlot: null }),
        );
        const probe = document.createElement("i");
        probe.style.color = "var(--modeler-canvas)";
        containerOf(surface).append(probe);
        const canvas = getComputedStyle(probe).color;
        const strokes = all(surface, ".peer-presence-outline").map(
            (outline) => getComputedStyle(outline).stroke,
        );
        const fills = all(surface, ".peer-presence-name").map(
            (name) => getComputedStyle(name).fill,
        );
        expect(fills).toEqual(strokes);
        expect(new Set(strokes).size).toBe(PALETTE.length + 1);
        for (const stroke of strokes) {
            expect(contrastRatio(stroke, canvas)).toBeGreaterThanOrEqual(look.atLeast);
        }
    });

    it("is one colour for the pointer, its name and the outline, dark theme included", async () => {
        const surface = await openViewer();
        for (const theme of ["light", "dark"] as const) {
            surface.setTheme(theme);
            show(surface, pointing(1, "Ada", { x: 200, y: 150 }, ["Task_1"]));
            const [outline] = all(surface, ".peer-presence-outline");
            const parts = all(surface, ".peer-presence-pointer *");
            expect(parts.map((part) => getComputedStyle(part).fill)).toEqual([
                getComputedStyle(outline!).stroke,
                getComputedStyle(outline!).stroke,
            ]);
        }
    });

    it("is the delivered colour in the light theme, a slot this version does not know included", async () => {
        const surface = await openViewer();
        surface.setTheme("light");
        show(surface, peer("Ada", ["Task_1"], { color: "#123456", colorSlot: 9 }));
        expect(getComputedStyle(all(surface, ".peer-presence-outline")[0]!).stroke).toBe(
            "rgb(18, 52, 86)",
        );
    });

    it("tells an agent from a person, and both from a selection and an outside change, by more than colour", async () => {
        const pair = await Pair.open();
        await pair.reload(
            await pair.peerText((modeling, element) =>
                modeling.updateLabel(element("Task_1"), "One"),
            ),
        );
        show(pair.local, peer("AI", ["Task_1"]), peer("Ada", ["Task_2"], { kind: "human" }));
        const dashes = (element: Element) => getComputedStyle(element).strokeDasharray;
        const [agent, person] = all(pair.local, ".peer-presence-outline");
        const mark = all(pair.local, '[data-element-id="Task_1"] > .djs-outline')[0]!;
        expect(new Set([agent!, person!, mark].map(dashes)).size).toBe(3);
        expect(dashes(person!)).toBe("none");
        const width = (element: Element) => (element as SVGGraphicsElement).getBBox().width;
        expect(width(agent!)).toBeGreaterThan(width(mark));

        pair.local.selection.selectElementsByIds(["Task_2"]);
        const selected = all(pair.local, '[data-element-id="Task_2"] > .djs-outline')[0]!;
        expect(width(person!)).toBeGreaterThan(width(selected));
    });

    it("lets clicks through to the diagram", async () => {
        const surface = await openViewer();
        show(surface, peer("Ada", ["Task_1"]), pointing(2, "Bo", { x: 200, y: 150 }));
        const drawn = all(
            surface,
            ".peer-presence *, .peer-presence-name, .peer-presence-pointer *",
        );
        expect(drawn).toHaveLength(4);
        for (const element of drawn) {
            expect(getComputedStyle(element).pointerEvents).toBe("none");
        }
    });
});
