import type { Disposer, Translate } from "@miragon/bpmn-modeler-types";

import { canZoomIn, canZoomOut, nextZoom } from "../../../canvas/service/zoomSteps";
import {
    currentZoomKeyPlatform,
    type ZoomKeyAction,
    type ZoomKeyPlatform,
} from "../../../keyboard/adapter/in/zoomKeys";
import { islandIcon } from "./islandIcon";
import { MAXIMIZE, MINUS, PLUS, type IconNode } from "./lucideIcons";

/** The slice of diagram-js's `Canvas` the zoom needs. */
export interface ZoomCanvas {
    zoom(): number;
    zoom(level: number, center: "auto"): number;
}

export interface ViewIslandOptions {
    canvas: ZoomCanvas;
    fit: () => void;
    /** Whether there is anything to fit; fit is disabled otherwise. */
    canFit: () => boolean;
    focusCanvas: () => void;
    isCanvasFocused: () => boolean;
    onCanvasFocusChanged: (listener: (focused: boolean) => void) => Disposer;
    /** The canvas's scale after it changed, by any means (the wheel included). */
    onZoomChanged: (listener: (zoom: number) => void) => Disposer;
    /** The diagram changed, so there may be something to fit now, or nothing any more. */
    onContentChanged: (listener: () => void) => Disposer;
    translate: Translate;
    /** Whose command modifier the key hints name; the page's by default. */
    platform?: ZoomKeyPlatform;
}

/** Which keys the tooltips and `aria-keyshortcuts` name: the zoom chords, and ⇧1 for fit. */
export interface KeyHints {
    zoom: boolean;
    fit: boolean;
}

export const VIEW_ISLAND_TEXTS = {
    corner: "View",
    label: "Zoom",
    zoomOut: "Zoom out",
    zoomIn: "Zoom in",
    zoomReset: "Zoom to 100%",
    zoomLevel: "Zoom to 100% (now {percent})",
    // The language sets the spacing: "86%", "86 %" with a no-break space in German.
    percent: "{value}%",
    fit: "Fit to view",
} as const;

interface KeyHint {
    label: string;
    aria: string;
}

const KEY_HINTS: Record<ZoomKeyPlatform, Record<ZoomKeyAction, KeyHint>> = {
    mac: {
        zoomOut: { label: "⌘−", aria: "Meta+Minus" },
        zoomReset: { label: "⌘0", aria: "Meta+0" },
        zoomIn: { label: "⌘+", aria: "Meta+Plus" },
        fit: { label: "⇧1", aria: "Shift+1" },
    },
    other: {
        zoomOut: { label: "Ctrl+Minus", aria: "Control+Minus" },
        zoomReset: { label: "Ctrl+0", aria: "Control+0" },
        zoomIn: { label: "Ctrl+Plus", aria: "Control+Plus" },
        fit: { label: "Shift+1", aria: "Shift+1" },
    },
};

/**
 * The canvas's view controls in one island: tools such as the minimap toggle, then − level + and
 * fit, styled by `island.css`. Buttons and keys zoom in the fixed steps about the centre; the
 * level resets to 100%. A pointer click hands the keyboard back to the canvas; Enter and Space
 * leave it on the button. The fit button carries `data-canvas-focused` while the canvas holds the
 * keyboard, drawn as a dot. It reads the canvas only when asked to act, and otherwise shows what
 * the canvas reports, so it can be built before the canvas has a view.
 */
export class ViewIsland {
    readonly element: HTMLElement;

    private readonly toolsEnd: HTMLElement;
    private readonly zoomOutButton: HTMLButtonElement;
    private readonly levelButton: HTMLButtonElement;
    private readonly zoomInButton: HTMLButtonElement;
    private readonly fitButton: HTMLButtonElement;
    private readonly disposers: Disposer[] = [];
    private readonly orderOf = new WeakMap<Element, number>();
    private readonly keyOf = new Map<HTMLButtonElement, ZoomKeyAction>();
    private zoom = 1;
    private disposed = false;

    private constructor(private readonly options: ViewIslandOptions) {
        const { translate } = options;
        this.element = document.createElement("div");
        this.element.className = "modeler-island view-island";
        this.element.setAttribute("role", "group");
        this.element.setAttribute("aria-label", translate(VIEW_ISLAND_TEXTS.label));

        this.toolsEnd = ViewIsland.separator("view-island-tools-end");
        this.toolsEnd.hidden = true;
        this.zoomOutButton = this.button("zoom-out", "zoomOut", VIEW_ISLAND_TEXTS.zoomOut, MINUS);
        this.levelButton = this.button("zoom-level", "zoomReset", VIEW_ISLAND_TEXTS.zoomReset);
        this.zoomInButton = this.button("zoom-in", "zoomIn", VIEW_ISLAND_TEXTS.zoomIn, PLUS);
        this.fitButton = this.button("fit-viewport-button", "fit", VIEW_ISLAND_TEXTS.fit, MAXIMIZE);
        this.element.append(
            this.toolsEnd,
            this.zoomOutButton,
            this.levelButton,
            this.zoomInButton,
            ViewIsland.separator(),
            this.fitButton,
        );

        this.fitButton.toggleAttribute("data-canvas-focused", options.isCanvasFocused());
        this.disposers.push(
            options.onCanvasFocusChanged((focused) =>
                this.fitButton.toggleAttribute("data-canvas-focused", focused),
            ),
            options.onZoomChanged((zoom) => this.show(zoom)),
            options.onContentChanged(() => this.refresh()),
        );
        this.refresh();
    }

    static create(options: ViewIslandOptions): ViewIsland {
        return new ViewIsland(options);
    }

    /** Places a tool before the zoom group, among the others by `order`, lowest first. */
    addTool(tool: HTMLElement, order: number): Disposer {
        this.orderOf.set(tool, order);
        const next = [...this.element.children].find(
            (child) => child === this.toolsEnd || (this.orderOf.get(child) ?? Infinity) > order,
        );
        this.element.insertBefore(tool, next ?? this.toolsEnd);
        this.toolsEnd.hidden = false;
        return () => {
            tool.remove();
            this.toolsEnd.hidden = this.element.firstElementChild === this.toolsEnd;
        };
    }

    /** Names the keys in the tooltips and `aria-keyshortcuts` where they reach the canvas. */
    showKeyHints(hints: KeyHints): void {
        const platform = this.options.platform ?? currentZoomKeyPlatform();
        for (const [button, action] of this.keyOf) {
            const hint = KEY_HINTS[platform][action];
            if (action === "fit" ? hints.fit : hints.zoom) {
                button.dataset.shortcut = hint.label;
                button.setAttribute("aria-keyshortcuts", hint.aria);
            } else {
                delete button.dataset.shortcut;
                button.removeAttribute("aria-keyshortcuts");
            }
        }
    }

    /** Shows `zoom` as the canvas's level and re-checks what each button can do. */
    show(zoom: number): void {
        this.zoom = zoom;
        this.refresh();
    }

    /** Runs what a zoom key asks for, unless its button is disabled. */
    perform(action: ZoomKeyAction): void {
        const { canvas } = this.options;
        const current = canvas.zoom();
        if (action === "zoomIn" && canZoomIn(current)) canvas.zoom(nextZoom(current, 1), "auto");
        else if (action === "zoomOut" && canZoomOut(current))
            canvas.zoom(nextZoom(current, -1), "auto");
        else if (action === "zoomReset") canvas.zoom(1, "auto");
        else if (action === "fit" && this.options.canFit()) this.options.fit();
        this.show(canvas.zoom());
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.disposers.forEach((dispose) => dispose());
        this.element.remove();
    }

    private refresh(): void {
        const { translate, canFit } = this.options;
        const { zoom } = this;
        const percent = translate(VIEW_ISLAND_TEXTS.percent, {
            value: String(Math.round(zoom * 100)),
        });
        this.levelButton.textContent = percent;
        this.levelButton.setAttribute(
            "aria-label",
            translate(VIEW_ISLAND_TEXTS.zoomLevel, { percent }),
        );
        ViewIsland.disable(this.zoomOutButton, !canZoomOut(zoom));
        ViewIsland.disable(this.zoomInButton, !canZoomIn(zoom));
        ViewIsland.disable(this.fitButton, !canFit());
    }

    private button(
        className: string,
        action: ZoomKeyAction,
        label: string,
        icon?: IconNode,
    ): HTMLButtonElement {
        const { translate } = this.options;
        const button = document.createElement("button");
        button.type = "button";
        button.className = `modeler-island-button ${className}`;
        const name = translate(label);
        button.dataset.tooltip = name;
        if (icon) {
            button.setAttribute("aria-label", name);
            button.append(islandIcon(icon));
        }
        this.keyOf.set(button, action);
        button.addEventListener("click", (event) => {
            if (button.getAttribute("aria-disabled") === "true") return;
            this.perform(action);
            if (event.detail > 0) this.options.focusCanvas();
        });
        return button;
    }

    private static disable(button: HTMLButtonElement, disabled: boolean): void {
        if (disabled) button.setAttribute("aria-disabled", "true");
        else button.removeAttribute("aria-disabled");
    }

    private static separator(extraClass?: string): HTMLElement {
        const separator = document.createElement("span");
        separator.className = ["modeler-island-separator", extraClass].filter(Boolean).join(" ");
        separator.setAttribute("aria-hidden", "true");
        return separator;
    }
}
