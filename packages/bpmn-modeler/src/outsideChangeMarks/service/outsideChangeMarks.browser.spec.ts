import "../../styles/default.css";
import "../../styles/themes.css";

import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type CommandStack from "diagram-js/lib/command/CommandStack";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NESTED_POOL_XML } from "../../__fixtures__/peerPatchXml";
import {
    type AnyService,
    closePairs,
    type Modeling,
    openModeler,
    Pair,
    reported,
    typeInPanel,
} from "../../__fixtures__/peerPair";
import { redrawDiagram, reloadBesideOwnEdits } from "../../kernel/service/diagramReloads";
import { OUTSIDE_CHANGE_MARKER } from "./OutsideChangeMarks";
import { GHOST_MIN_MS } from "./RemovedElementGhosts";

afterEach(async () => {
    expect(reported).toEqual([]);
    await closePairs();
});

/** The ids the canvas shows a mark on, by what is drawn and not by what the service holds. */
function marks(pair: Pair): string[] {
    return [
        ...pair
            .service<Canvas>("canvas")
            .getContainer()
            .querySelectorAll(`.djs-element.${OUTSIDE_CHANGE_MARKER}`),
    ]
        .map((gfx) => gfx.getAttribute("data-element-id")!)
        .sort();
}

const ghosts = (pair: Pair): Element[] => [
    ...pair.service<Canvas>("canvas").getContainer().querySelectorAll(".outside-change-ghost"),
];

const visualOf = (pair: Pair, id: string): SVGElement =>
    pair.service<ElementRegistry>("elementRegistry").getGraphics(id) as unknown as SVGElement;

const rename =
    (id: string, name: string): Parameters<Pair["peerText"]>[0] =>
    (modeling, element) =>
        modeling.updateLabel(element(id), name);

/** A text the patch refuses, so the reload imports: a root element nothing shows. */
const withMessage = (text: string): string =>
    text.replace("<bpmn:process ", '<bpmn:message id="Message_1" name="M" /><bpmn:process ');

describe("marks of an outside change", () => {
    it.each<{ name: string; id: string; shown: string[] }>([
        { name: "a task", id: "Task_1", shown: ["Task_1"] },
        { name: "an event with its label", id: "End_1", shown: ["End_1", "End_1_label"] },
        { name: "a gateway", id: "Gateway_1", shown: ["Gateway_1", "Gateway_1_label"] },
        { name: "a flow with its label", id: "Flow_4", shown: ["Flow_4", "Flow_4_label"] },
        { name: "a pool", id: "Pool_1", shown: ["Pool_1"] },
        { name: "a lane", id: "Lane_B", shown: ["Lane_B"] },
        { name: "an expanded sub-process", id: "Sub_1", shown: ["Sub_1"] },
        { name: "a collapsed sub-process", id: "Collapsed_1", shown: ["Collapsed_1"] },
    ])("marks $name, patched and imported alike", async ({ id, shown }) => {
        const pair = await Pair.open();
        const text = await pair.peerText(rename(id, "Changed"));

        expect(await pair.reload(text)).toBe("patched");
        expect(marks(pair)).toEqual(shown);

        pair.local.selection.selectElementsByIds([id]);
        expect(marks(pair)).toEqual([]);

        const again = withMessage(await pair.peerText(rename(id, "Again")));
        expect(await pair.reload(again)).toBe("imported");
        // The selection survives the import; the mark tells what reached the selected element.
        expect(marks(pair)).toEqual(shown);
    });

    it("marks what a peer adds, data objects and annotations included", async () => {
        const pair = await Pair.open();
        const added: string[] = [];
        const text = await pair.peerText((modeling, element) => {
            for (const type of ["bpmn:Task", "bpmn:DataObjectReference", "bpmn:TextAnnotation"]) {
                const shape = (modeling as AnyService).createShape(
                    { type },
                    { x: 950, y: 440 },
                    element("Pool_1"),
                );
                added.push(shape.id);
            }
        });
        await pair.reload(text);
        expect(marks(pair)).toEqual(expect.arrayContaining(added));
        expect(marks(pair)).not.toContain("Pool_1");
    });

    it("keeps a mark across later changes of others, a patch and an import alike", async () => {
        const pair = await Pair.open();
        await pair.reload(await pair.peerText(rename("Task_1", "One")));
        await pair.reload(await pair.peerText(rename("Task_2", "Two")));
        expect(marks(pair)).toEqual(["Task_1", "Task_2"]);
        await pair.reload(withMessage(await pair.peerText(rename("Lane_B", "Three"))));
        expect(marks(pair)).toEqual(["Lane_B", "Task_1", "Task_2"]);
    });

    it("keeps the marks when a changed language draws every element anew", async () => {
        const pair = await Pair.open();
        const text = await pair.peerText(rename("Task_1", "One"));
        await pair.reload(text);
        await redrawDiagram(pair.local, text);
        expect(marks(pair)).toEqual(["Task_1"]);
    });

    it("clears the mark of the element the user edits, and no other", async () => {
        const pair = await Pair.open();
        await pair.reload(await pair.peerText(rename("Task_1", "One")));
        await pair.reload(await pair.peerText(rename("Task_2", "Two")));
        pair.service<Modeling>("modeling").updateLabel(pair.element("Task_2"), "Mine");
        expect(marks(pair)).toEqual(["Task_1"]);
        pair.service<CommandStack>("commandStack").undo();
        expect(marks(pair)).toEqual(["Task_1"]);
    });

    it("clears a mark that reached the selected element once the user leaves it", async () => {
        const pair = await Pair.open();
        pair.local.selection.selectElementsByIds(["Task_1"]);
        await pair.reload(await pair.peerText(rename("Task_1", "One")));
        expect(marks(pair)).toEqual(["Task_1"]);
        pair.local.selection.selectElementsByIds([]);
        expect(marks(pair)).toEqual([]);
    });

    it("marks only the peer's part of a text merged with our edit", async () => {
        const pair = await Pair.open();
        pair.service<Modeling>("modeling").updateLabel(pair.element("Task_2"), "Mine");
        const merged = (await pair.local.exportDiagram()).replace('name="First"', 'name="Theirs"');
        await pair.reload(merged);
        expect(marks(pair)).toEqual(["Task_1"]);
    });

    it.each<{ name: string; wrap(text: string): string; drawn: string }>([
        { name: "patched", wrap: (text) => text, drawn: "patched" },
        { name: "imported", wrap: withMessage, drawn: "imported" },
    ])(
        "marks only the peer's part of a $name text that lacks our edit",
        async ({ wrap, drawn }) => {
            const pair = await Pair.open();
            const base = await pair.local.exportDiagram();
            const peer = wrap(await pair.peerText(rename("Task_1", "Theirs")));
            pair.service<Modeling>("modeling").updateLabel(pair.element("Task_2"), "Mine");
            const mine = await pair.local.exportDiagram();

            await reloadBesideOwnEdits(pair.local, peer, [{ shown: mine, expected: base }]);

            expect(pair.service<AnyService>("diagramReloads").lastReload).toBe(drawn);
            await vi.waitFor(() => expect(marks(pair)).toEqual(["Task_1"]));
            // The next text is judged by its own texts alone.
            await pair.reload(peer.replace('name="Second"', 'name="Set by them"'));
            expect(marks(pair)).toEqual(["Task_1", "Task_2"]);
        },
    );

    it("leaves no ghost where a text takes away again what we deleted", async () => {
        const pair = await Pair.open();
        const base = await pair.local.exportDiagram();
        const sent = await pair.peerText((modeling, element) =>
            (modeling as AnyService).removeShape(element("Task_2")),
        );

        const told = vi.spyOn(pair.service<AnyService>("diagramReloads"), "announceReload");
        await reloadBesideOwnEdits(pair.local, sent, [{ shown: base, expected: sent }]);
        await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(2));

        expect(pair.element("Task_2")).toBeUndefined();
        expect([marks(pair), ghosts(pair)]).toEqual([[], []]);
    });

    it("marks as without our texts when one of them cannot be read", async () => {
        const pair = await Pair.open();
        const base = await pair.local.exportDiagram();
        const text = await pair.peerText(rename("Task_1", "Theirs"));

        await reloadBesideOwnEdits(pair.local, text, [{ shown: "<not bpmn", expected: base }]);

        await vi.waitFor(() => expect(marks(pair)).toEqual(["Task_1"]));
        expect(reported.splice(0)).toHaveLength(1);
    });

    it("keeps earlier marks through a reload whose own marks follow", async () => {
        const pair = await Pair.open();
        await pair.reload(await pair.peerText(rename("Lane_B", "Before")));
        const base = await pair.local.exportDiagram();
        const text = withMessage(await pair.peerText(rename("Task_1", "Theirs")));

        await reloadBesideOwnEdits(pair.local, text, [{ shown: base, expected: base }]);

        expect(marks(pair)).toEqual(["Lane_B"]);
        await vi.waitFor(() => expect(marks(pair)).toEqual(["Lane_B", "Task_1"]));
    });

    it("tells nothing of a reload whose surface was destroyed meanwhile", async () => {
        const pair = await Pair.open();
        const base = await pair.local.exportDiagram();
        const text = await pair.peerText(rename("Task_1", "Theirs"));
        const told = vi.spyOn(pair.service<AnyService>("diagramReloads"), "announceReload");
        await reloadBesideOwnEdits(pair.local, text, [{ shown: base, expected: base }]);
        told.mockClear();
        pair.local.destroy();
        await new Promise((resolve) => setTimeout(resolve, 100));

        expect(told).not.toHaveBeenCalled();
    });

    it("marks nothing in a document that took the reloaded one's place meanwhile", async () => {
        const pair = await Pair.open();
        const base = await pair.local.exportDiagram();
        const text = await pair.peerText(rename("Task_1", "Theirs"));
        const fromXML = vi.spyOn(pair.service<AnyService>("moddle"), "fromXML");
        await reloadBesideOwnEdits(pair.local, text, [{ shown: base, expected: base }]);
        await pair.local.loadDiagram(text);
        fromXML.mockClear();

        await vi.waitFor(() => expect(fromXML).toHaveBeenLastCalledWith(base, "bpmn:Definitions"));
        await new Promise((resolve) => setTimeout(resolve, 50));

        expect(marks(pair)).toEqual([]);
    });

    it("marks nothing for our own edits, the same text, an opened or a new diagram", async () => {
        const pair = await Pair.open();
        pair.service<Modeling>("modeling").moveElements([pair.element<Shape>("Task_1")], {
            x: 0,
            y: 30,
        });
        await pair.reload(await pair.local.exportDiagram());
        expect(marks(pair)).toEqual([]);

        const text = await pair.peerText(rename("Task_1", "One"));
        await pair.reload(text);
        await pair.local.loadDiagram(NESTED_POOL_XML);
        expect(marks(pair)).toEqual([]);
        await pair.reload(await pair.peerText(rename("Task_2", "Two")));
        // `First` became `One` against the opened file: both differ from what it showed.
        expect(marks(pair)).toEqual(["Task_1", "Task_2"]);
        await pair.local.newDiagram();
        expect(marks(pair)).toEqual([]);
    });

    it("clears every mark with Select All", async () => {
        const pair = await Pair.open();
        await pair.reload(await pair.peerText(rename("Task_1", "One")));
        await pair.reload(await pair.peerText(rename("Flow_4", "Else")));
        pair.service<AnyService>("editorActions").trigger("selectElements");
        expect(marks(pair)).toEqual([]);
    });

    it("reports a listener that throws and still resolves the reload", async () => {
        const pair = await Pair.open();
        const broken = new Error("broken listener");
        pair.service<AnyService>("diagramReloads").listen({
            reloaded: () => {
                throw broken;
            },
            replaced: () => undefined,
        });
        expect(await pair.reload(await pair.peerText(rename("Task_1", "One")))).toBe("patched");
        expect(marks(pair)).toEqual(["Task_1"]);
        expect(reported.splice(0)).toEqual([broken]);
    });

    it("keeps the marks when a text cannot be read", async () => {
        const pair = await Pair.open();
        await pair.reload(await pair.peerText(rename("Task_1", "One")));
        await expect(pair.local.reloadDiagram("<not bpmn")).rejects.toThrow();
        expect(marks(pair)).toEqual(["Task_1"]);
    });

    it("keeps a mark while the panel holds input on another element", async () => {
        const pair = await Pair.open();
        await typeInPanel(pair, "Task_2", "Typing");
        await pair.reload(withMessage(await pair.peerText(rename("Task_1", "One"))));
        expect(marks(pair)).toEqual(["Task_1"]);
        pair.local.flushPendingInput();
    });

    it("exports a marked diagram as an unmarked one and leaves the undo stack alone", async () => {
        const pair = await Pair.open();
        const commandStack = pair.service<CommandStack>("commandStack");
        const text = await pair.peerText((modeling, element) => {
            modeling.updateLabel(element("Task_1"), "One");
            modeling.moveElements([element("Task_2")], { x: 10, y: 0 });
        });
        await pair.reload(text);
        expect(marks(pair).length).toBeGreaterThan(1);
        expect(commandStack.canUndo()).toBe(false);
        expect(pair.commandStackChanges).toEqual([]);
        const unmarked = await openModeler(text, 600, 400, true);
        expect(await pair.local.exportDiagram()).toBe(await unmarked.exportDiagram());
    });
});

describe("the ghost of a removed element", () => {
    const remove =
        (...ids: string[]): Parameters<Pair["peerText"]>[0] =>
        (modeling, element) =>
            ids.forEach((id) => (modeling as AnyService).removeShape(element(id)));

    const places = (pair: Pair): number[][] =>
        ghosts(pair).map((ghost) =>
            ["x", "y", "width", "height"].map((name) => Number(ghost.getAttribute(name))),
        );

    /** A click on the empty canvas, which changes no selection. */
    const clickCanvas = (pair: Pair): void => {
        pair.service<Canvas>("canvas")
            .getContainer()
            .querySelector(":scope > svg")!
            .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    };

    const showPlane = (pair: Pair, id: string): void => {
        const canvas = pair.service<Canvas>("canvas");
        canvas.setRootElement(canvas.findRoot(id) as never);
    };

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"] });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const passTime = (ms: number): void => {
        vi.setSystemTime(Date.now() + ms);
    };

    it("outlines the old place until a click, but at least for a moment", async () => {
        const pair = await Pair.open();
        const { x, y, width, height } = pair.element("Task_2");
        await pair.reload(await pair.peerText(remove("Task_2")));
        expect(places(pair)).toEqual([[x, y, width, height]]);

        clickCanvas(pair);
        expect(ghosts(pair)).toHaveLength(1);
        passTime(GHOST_MIN_MS * 10);
        expect(ghosts(pair)).toHaveLength(1);
        clickCanvas(pair);
        expect(ghosts(pair)).toEqual([]);
    });

    it.each<{ name: string; act: (pair: Pair) => void }>([
        {
            name: "an edit",
            act: (pair) =>
                pair.service<Modeling>("modeling").updateLabel(pair.element("Task_1"), "Mine"),
        },
        {
            name: "Select All",
            act: (pair) => pair.service<AnyService>("editorActions").trigger("selectElements"),
        },
    ])("goes with $name", async ({ act }) => {
        const pair = await Pair.open();
        await pair.reload(await pair.peerText(remove("Task_2")));
        passTime(GHOST_MIN_MS);
        act(pair);
        expect(ghosts(pair)).toEqual([]);
    });

    it("stays across later changes of others, a patch and an import alike", async () => {
        const pair = await Pair.open();
        pair.local.selection.selectElementsByIds(["Task_1"]);
        await pair.reload(await pair.peerText(remove("Task_2")));
        const place = places(pair);
        passTime(GHOST_MIN_MS);
        expect(await pair.reload(await pair.peerText(rename("Lane_B", "Two")))).toBe("patched");
        expect(places(pair)).toEqual(place);
        const text = withMessage(await pair.peerText(rename("Lane_B", "Three")));
        expect(await pair.reload(text)).toBe("imported");
        expect(places(pair)).toEqual(place);
    });

    it("goes when the element comes back, and with another document", async () => {
        const pair = await Pair.open();
        const before = await pair.local.exportDiagram();
        await pair.reload(await pair.peerText(remove("Task_2")));
        await pair.reload(before);
        expect(ghosts(pair)).toEqual([]);

        await pair.reload(await pair.peerText(rename("Lane_B", "Two")));
        expect(ghosts(pair)).toHaveLength(1);
        await pair.local.loadDiagram(NESTED_POOL_XML);
        expect(ghosts(pair)).toEqual([]);
    });

    it("shows only on the plane that held the shape, once the user opens it", async () => {
        const pair = await Pair.open();
        await pair.reload(await pair.peerText(remove("Task_C")));
        expect(ghosts(pair)).toEqual([]);
        passTime(GHOST_MIN_MS);
        clickCanvas(pair);

        const root = pair.service<Canvas>("canvas").getRootElement().id;
        showPlane(pair, "Collapsed_1_plane");
        expect(ghosts(pair)).toHaveLength(1);
        clickCanvas(pair);
        showPlane(pair, root);
        expect(ghosts(pair)).toEqual([]);
        showPlane(pair, "Collapsed_1_plane");
        passTime(GHOST_MIN_MS);
        clickCanvas(pair);
        expect(ghosts(pair)).toEqual([]);
    });
});

describe("the look of a mark", () => {
    it.each(["light", "dark"] as const)("is a dashed outline of its own, %s", async (theme) => {
        const pair = await Pair.open();
        pair.local.setTheme(theme);
        await pair.reload(await pair.peerText(rename("Task_1", "One")));
        const outline = visualOf(pair, "Task_1").querySelector(".djs-outline")!;
        const style = getComputedStyle(outline);
        expect(style.visibility).toBe("visible");
        expect(style.strokeDasharray).not.toBe("none");
        const marked = style.stroke;

        pair.local.selection.selectElementsByIds(["Task_1"]);
        expect(getComputedStyle(outline).stroke).not.toBe(marked);
        expect(getComputedStyle(outline).strokeDasharray).toBe("none");
    });

    it("is a halo on a connection, whose dashes BPMN gives a meaning", async () => {
        const pair = await Pair.open();
        const drawn = (): CSSStyleDeclaration =>
            getComputedStyle(visualOf(pair, "Flow_4").querySelector(".djs-visual")!);
        expect(drawn().filter).toBe("none");
        await pair.reload(await pair.peerText(rename("Flow_4", "Else")));
        expect(drawn().filter).toContain("drop-shadow");
    });
});
