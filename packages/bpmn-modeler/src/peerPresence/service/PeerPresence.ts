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

import { isSubProcessPlane, type PlaneRoot } from "../../kernel/domain/planeRoot";
import { boxContour, routeContour } from "../domain/contour";
import { onlyPointersMoved, pointerOf, standsAtPointer } from "../domain/pointer";
import { nameAnchor, presencePlan } from "../domain/presencePlan";
import { PEER_PRESENCE_TEXTS } from "../domain/presenceTexts";

const SVG = "http://www.w3.org/2000/svg";

const LAYER = "peer-presence";
const LAYER_ABOVE_ELEMENTS = 1;

const POINTER_LAYER = "peer-presence-pointers";
const LAYER_ABOVE_NAMES = 2;

/** Clear of the selection's outline and an outside change's mark, which lie 5px outside a shape. */
const FIRST_OUTLINE_DISTANCE = 10;
const OUTLINE_STEP = 5;

/** In screen pixels, as a name keeps its size at every zoom. */
const NAME_LINE = 14;
const NAME_GAP = 4;

/** designIQ's own arrow, in screen pixels, with its tip at the origin. */
const ARROW = "M0,0 L0,14 L4,10.5 L6.5,16 L9,15 L6.5,9.5 L11,9.5 Z";
const POINTER_NAME = { x: "12", y: "24" };

interface DrawnName {
    readonly clientId: number;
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
 * selects or edits, an arrow where each points, and a list of those without an
 * outline in the shown view. It is page state: it reaches neither the model nor the command stack nor an export.
 */
export class PeerPresence {
    static $inject = ["eventBus", "canvas", "elementRegistry", "translate"];

    private peers: readonly Peer[] = [];

    private drawn: Element[] = [];

    private names: DrawnName[] = [];

    /** By client id: a pointer moves many times a second and keeps its element. */
    private readonly pointers = new Map<number, SVGGElement>();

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
        eventBus.on(["canvas.viewbox.changed", "canvas.resized"], () => this.place());
        eventBus.on("diagram.destroy", () => {
            this.hasDiagram = false;
            this.names = [];
            this.pointers.clear();
        });
    }

    show(peers: readonly Peer[]): void {
        const isDrawn = onlyPointersMoved(this.peers, peers);
        this.peers = peers;
        if (isDrawn) this.place();
        else this.draw();
    }

    private redraw(): void {
        if (this.peers.length > 0) this.draw();
    }

    private draw(): void {
        for (const element of [...this.drawn, ...this.pointers.values()]) element.remove();
        this.drawn = [];
        this.names = [];
        this.pointers.clear();
        if (!this.hasDiagram || this.peers.length === 0) return;

        const { outlined, listed } = presencePlan(this.peers, (id) => this.isShown(id));
        if (outlined.length > 0) {
            const layer = this.canvas.getLayer(LAYER, LAYER_ABOVE_ELEMENTS);
            for (const { clientId, user, outlines } of outlined) {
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
                    clientId,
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
        }
        if (listed.length > 0) this.list(listed);
        this.place();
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

    /** Puts what keeps its size on the screen in its place in the view. */
    private place(): void {
        if (!this.hasDiagram || this.peers.length === 0) return;
        const pointing = this.pointing();
        this.placePointers(pointing);
        this.placeNames(pointing);
    }

    private pointing(): Map<number, { user: PeerUser; at: PolylinePoint }> {
        if (isSubProcessPlane(this.canvas.getRootElement() as PlaneRoot)) return new Map();
        return new Map(
            this.peers.flatMap((peer) => {
                const at = pointerOf(peer);
                return at ? [[peer.clientId, { user: peer.user, at }]] : [];
            }),
        );
    }

    private placePointers(pointing: ReturnType<PeerPresence["pointing"]>): void {
        for (const [clientId, pointer] of this.pointers) {
            if (pointing.has(clientId)) continue;
            pointer.remove();
            this.pointers.delete(clientId);
        }
        const { scale } = this.canvas.viewbox();
        for (const [clientId, { user, at }] of pointing) {
            const pointer = this.pointers.get(clientId) ?? this.drawPointer(clientId, user);
            pointer.setAttribute("transform", `translate(${at.x} ${at.y}) scale(${1 / scale})`);
        }
    }

    private drawPointer(clientId: number, user: PeerUser): SVGGElement {
        const pointer = dress(svg("g", { class: "peer-presence-pointer" }), user);
        const name = svg("text", { class: "peer-presence-pointer-name", ...POINTER_NAME });
        name.textContent = user.name;
        pointer.append(svg("path", { class: "peer-presence-arrow", d: ARROW }), name);
        this.canvas.getLayer(POINTER_LAYER, LAYER_ABOVE_NAMES).append(pointer);
        this.pointers.set(clientId, pointer);
        return pointer;
    }

    private placeNames(pointing: ReturnType<PeerPresence["pointing"]>): void {
        if (this.names.length === 0) return;
        const viewbox = this.canvas.viewbox();
        const { x, y, width, height, scale } = viewbox;
        const nameHeight = (NAME_LINE + NAME_GAP) / scale;
        const view = { x, y: y + nameHeight, width, height: height - nameHeight };
        for (const { clientId, text, outlines } of this.names) {
            const isAtPointer = standsAtPointer(pointing.get(clientId)?.at, viewbox);
            text.style.display = isAtPointer ? "none" : "";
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
