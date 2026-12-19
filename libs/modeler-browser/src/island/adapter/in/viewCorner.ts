import type { Disposer, Translate } from "@miragon/bpmn-modeler-types";

import { fitCanvasToContent, type FittableCanvas } from "../../../canvas/service/fitCanvas";
import { hostKeepsZoomKeys, zoomKeyAction } from "../../../keyboard/adapter/in/zoomKeys";
import { CanvasCorner } from "./canvasCorner";
import { cancelPendingTooltip, type HoverTooltip, registerCornerTooltips } from "./cornerTooltips";
import { VIEW_ISLAND_TEXTS, ViewIsland } from "./viewIsland";

interface RootElement {
    children?: readonly unknown[];
}

export interface ViewCanvas extends FittableCanvas {
    zoom(): number;
    zoom(level: number, center: "auto"): number;
    zoom(target: "fit-viewport"): void;
    focus(): void;
    isFocused(): boolean;
    getRootElement(): RootElement;
}

export interface ViewEventBus {
    on(event: string, listener: (event: never) => unknown): void;
    off(event: string, listener: (event: never) => unknown): void;
}

type KeyListener = (context: { keyEvent: KeyboardEvent }) => unknown;

/** The slice of diagram-js's `Keyboard` the zoom keys need. */
export interface ZoomKeyboard {
    addListener(priority: number, listener: KeyListener): void;
    removeListener(listener: KeyListener): void;
    /** The node the keys are bound to; none while unbound. */
    getBinding(): EventTarget | null | undefined;
}

export interface ViewCornerServices {
    canvas: ViewCanvas;
    eventBus: ViewEventBus;
    translate: Translate;
    /** diagram-js's keyboard; without it, or unbound, the island has no keys. */
    keyboard?: ZoomKeyboard;
    hoverTooltip?: HoverTooltip;
}

// Ahead of diagram-js's own zoom bindings (1000), so a press zooms once, in our steps.
const BEFORE_THE_ZOOM_BINDINGS = 2000;
const CONTENT_EVENTS = ["elements.changed", "import.done", "root.set"];
const BINDING_EVENTS = ["keyboard.bind", "keyboard.unbind"];
const VIEW_ISLAND_ORDER = 10;

function subscribe(eventBus: ViewEventBus, events: string[], listener: () => void): Disposer {
    events.forEach((event) => eventBus.on(event, listener));
    return () => events.forEach((event) => eventBus.off(event, listener));
}

/**
 * The canvas's bottom-right corner with the view island, wired to a diagram-js canvas: the zoom
 * buttons, fit, the canvas-focus dot, the tooltips and the zoom keys through diagram-js's keyboard.
 * Built unattached, so tools can join the island before the canvas's own chrome is there. It learns
 * the level and the shown root from the canvas's events; a corner built after the import reads
 * them once with `syncView`.
 */
export class ViewCorner {
    readonly island: ViewIsland;

    private readonly corner: CanvasCorner;
    private readonly onKey: KeyListener;
    private readonly onBindingChanged = () => this.syncKeyHints();
    private readonly onRootSet = (event: { element: RootElement }) => {
        this.root = event.element;
    };
    private root: RootElement | undefined;

    private constructor(private readonly services: ViewCornerServices) {
        const { canvas, eventBus, translate, keyboard, hoverTooltip } = services;
        this.corner = CanvasCorner.create({
            corner: "bottom-right",
            label: translate(VIEW_ISLAND_TEXTS.corner),
        });
        // Before the island's own listener, which asks whether the new root has anything to fit.
        eventBus.on("root.set", this.onRootSet);
        this.island = ViewIsland.create({
            canvas,
            fit: () => fitCanvasToContent(canvas),
            canFit: () => (this.root?.children?.length ?? 0) > 0,
            focusCanvas: () => canvas.focus(),
            isCanvasFocused: () => canvas.isFocused(),
            onCanvasFocusChanged: (listener) => {
                const onChange = (event: { focused: boolean }) => listener(event.focused);
                eventBus.on("canvas.focus.changed", onChange);
                return () => eventBus.off("canvas.focus.changed", onChange);
            },
            onZoomChanged: (listener) => {
                const onChange = (event: { viewbox: { scale: number } }) =>
                    listener(event.viewbox.scale);
                eventBus.on("canvas.viewbox.changed", onChange);
                return () => eventBus.off("canvas.viewbox.changed", onChange);
            },
            onContentChanged: (listener) => subscribe(eventBus, CONTENT_EVENTS, listener),
            translate,
        });
        this.corner.add(this.island.element, VIEW_ISLAND_ORDER);
        if (hoverTooltip) registerCornerTooltips(hoverTooltip, this.corner.element);
        this.onKey = ({ keyEvent }) => {
            const action = zoomKeyAction(keyEvent);
            if (!action) return undefined;
            this.island.perform(action);
            return true;
        };
        keyboard?.addListener(BEFORE_THE_ZOOM_BINDINGS, this.onKey);
        BINDING_EVENTS.forEach((event) => eventBus.on(event, this.onBindingChanged));
    }

    static create(services: ViewCornerServices): ViewCorner {
        return new ViewCorner(services);
    }

    /** Places the corner as the canvas container's last child. */
    attach(): void {
        this.corner.attach(this.services.canvas.getContainer());
        this.syncKeyHints();
    }

    /** Reads the level and the root of a canvas that already shows a diagram. */
    syncView(): void {
        const { canvas } = this.services;
        this.root = canvas.getRootElement();
        this.island.show(canvas.zoom());
    }

    /**
     * Names the keys while diagram-js's keyboard is bound; the zoom chords only where the host lets
     * them reach the page. The surface may land in such a page only after it is attached.
     */
    syncKeyHints(): void {
        const { keyboard, canvas } = this.services;
        const bound = Boolean(keyboard?.getBinding());
        this.island.showKeyHints({
            zoom: bound && !hostKeepsZoomKeys(canvas.getContainer()),
            fit: bound,
        });
    }

    dispose(): void {
        cancelPendingTooltip(this.corner.element);
        this.services.eventBus.off("root.set", this.onRootSet);
        BINDING_EVENTS.forEach((event) => this.services.eventBus.off(event, this.onBindingChanged));
        this.services.keyboard?.removeListener(this.onKey);
        this.island.dispose();
        this.corner.dispose();
    }
}
