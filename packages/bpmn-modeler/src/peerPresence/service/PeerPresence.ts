import {
    DIAGRAM_PATCHED,
    type Peer,
    type PeerUser,
    type PolylinePoint,
    type Translate,
} from "@miragon/bpmn-modeler-types";
import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type { Connection, Shape } from "diagram-js/lib/model/Types";

import { boxContour, routeContour } from "../domain/contour";
import { nameAnchor, presencePlan } from "../domain/presencePlan";
import { PEER_PRESENCE_TEXTS } from "../domain/presenceTexts";

const SVG = "http://www.w3.org/2000/svg";

const LAYER = "peer-presence";
const LAYER_ABOVE_ELEMENTS = 1;

/** Clear of the selection's outline and an outside change's mark, which lie 5px outside a shape. */
const FIRST_OUTLINE_DISTANCE = 10;
const OUTLINE_STEP = 5;

/** In screen pixels, as a name keeps its size at every zoom. */
const NAME_LINE = 14;
const NAME_GAP = 4;

interface DrawnName {
    readonly text: SVGTextElement;
    readonly outlines: Parameters<typeof nameAnchor>[0];
}

/** The sheet gives the peer's slot a colour of its own where the delivered one, set here, does not read. */
function dress<E extends HTMLElement | SVGElement>(element: E, user: PeerUser): E {
    element.setAttribute("data-peer-kind", user.kind);
    if (user.colorSlot !== null) element.setAttribute("data-peer-slot", String(user.colorSlot));
    element.style.color = user.color;
    return element;
}

function svg<K extends keyof SVGElementTagNameMap>(
    tag: K,
    attributes: Record<string, string>,
): SVGElementTagNameMap[K] {
    const element = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    return element;
}

/**
 * Draws who else works on the document: an outline around what each peer
 * selects or edits, and a list of those without one in the shown view. It is
 * page state: it reaches neither the model nor the command stack nor an export.
 */
export class PeerPresence {
    static $inject = ["eventBus", "canvas", "elementRegistry", "translate"];

    private peers: readonly Peer[] = [];

    private drawn: Element[] = [];

    private names: DrawnName[] = [];

    /** Before the first import and after the surface is gone there is no diagram to draw on. */
    private hasDiagram = false;

    constructor(
        eventBus: EventBus,
        private readonly canvas: Canvas,
        private readonly elementRegistry: ElementRegistry,
        private readonly translate: Translate,
    ) {
        eventBus.on("import.done", ({ error }: { error?: unknown }) => {
            this.hasDiagram = !error;
            this.draw();
        });
        eventBus.on([DIAGRAM_PATCHED, "elements.changed", "root.set"], () => this.redraw());
        eventBus.on("canvas.viewbox.changed", () => this.placeNames());
        eventBus.on("diagram.destroy", () => {
            this.hasDiagram = false;
            this.names = [];
        });
    }

    show(peers: readonly Peer[]): void {
        this.peers = peers;
        this.draw();
    }

    private redraw(): void {
        if (this.peers.length > 0) this.draw();
    }

    private draw(): void {
        for (const element of this.drawn) element.remove();
        this.drawn = [];
        this.names = [];
        if (!this.hasDiagram || this.peers.length === 0) return;

        const { outlined, listed } = presencePlan(this.peers, (id) => this.isShown(id));
        if (outlined.length > 0) {
            const layer = this.canvas.getLayer(LAYER, LAYER_ABOVE_ELEMENTS);
            for (const { user, outlines } of outlined) {
                const group = dress(svg("g", { class: "peer-presence" }), user);
                for (const { elementId, rank } of outlines) {
                    const contour = this.contourOf(elementId, rank);
                    group.append(
                        svg("polygon", {
                            "class": "peer-presence-outline",
                            "data-peer-on": elementId,
                            "points": contour.map(({ x, y }) => `${x},${y}`).join(" "),
                        }),
                    );
                }
                this.drawn.push(group);
                const text = dress(svg("text", { class: "peer-presence-name" }), user);
                text.textContent = user.name;
                this.names.push({
                    text,
                    outlines: outlines.map(({ elementId, rank, outermost }) => ({
                        contour: this.contourOf(elementId, outermost),
                        rank,
                    })),
                });
            }
            // After every outline, so none runs through a name.
            this.drawn.push(...this.names.map(({ text }) => text));
            layer.append(...this.drawn);
            this.placeNames();
        }
        if (listed.length > 0) this.list(listed);
    }

    private isShown(elementId: string): boolean {
        const element = this.elementRegistry.get(elementId) as Shape | Connection | undefined;
        const root = this.canvas.getRootElement();
        return (
            element !== undefined &&
            element !== root &&
            !element.hidden &&
            this.canvas.findRoot(element) === root
        );
    }

    private contourOf(elementId: string, rank: number): PolylinePoint[] {
        const element = this.elementRegistry.get(elementId) as Shape | Connection;
        const distance = FIRST_OUTLINE_DISTANCE + rank * OUTLINE_STEP;
        return "waypoints" in element
            ? routeContour(element.waypoints, distance)
            : boxContour(element as Shape, distance);
    }

    private placeNames(): void {
        if (this.names.length === 0) return;
        const { x, y, width, height, scale } = this.canvas.viewbox();
        const nameHeight = (NAME_LINE + NAME_GAP) / scale;
        const view = { x, y: y + nameHeight, width, height: height - nameHeight };
        for (const { text, outlines } of this.names) {
            const anchor = nameAnchor(outlines, view);
            if (!anchor) continue;
            text.setAttribute(
                "transform",
                `translate(${anchor.x} ${anchor.y}) scale(${1 / scale})`,
            );
            text.setAttribute("y", String(-NAME_GAP - anchor.rank * NAME_LINE));
        }
    }

    private list(users: readonly PeerUser[]): void {
        const list = document.createElement("ul");
        list.className = "peer-presence-list";
        list.setAttribute("aria-label", this.translate(PEER_PRESENCE_TEXTS.list));
        for (const user of users) {
            const item = dress(document.createElement("li"), user);
            const name = document.createElement("span");
            name.textContent = user.name;
            const swatch = svg("svg", { "class": "peer-presence-swatch", "aria-hidden": "true" });
            swatch.append(svg("line", { x1: "0", y1: "1", x2: "18", y2: "1" }));
            item.append(swatch, name);
            list.append(item);
        }
        const container = this.canvas.getContainer();
        // The islands' corners stay the container's last children.
        container.insertBefore(list, container.querySelector(":scope > [data-corner]"));
        this.drawn.push(list);
    }
}
