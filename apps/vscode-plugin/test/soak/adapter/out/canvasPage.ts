// Reads of our page that Playwright runs inside it: each is serialised on its
// own, so it may use no import and no value of this module; types are erased.

import type { CanvasCover, ScreenBox } from "../../domain/freeCanvas";
import type { ListItemFieldState, PanelListItemField } from "../../domain/panelListItem";
import type { PeerChangeSighting, PeerChangeWatch } from "../../domain/peerShown";

/* global document, window, performance, MutationObserver, HTMLInputElement, HTMLTextAreaElement, requestAnimationFrame, SVGGElement */

export function isDragUnderWayInPage(): boolean {
    return (
        document.querySelector(".djs-drag-group, .djs-dragging") !== null ||
        [...document.body.classList].some((name) => name.startsWith("djs-cursor"))
    );
}

export function shapeCountInPage(): number {
    return document.querySelectorAll(".djs-container .djs-element.djs-shape").length;
}

/** The properties panel's Name field. */
export const PANEL_NAME_FIELD_ID = "bio-properties-panel-name";

export function panelFieldValueInPage(_body: Element, fieldId: string): string | null {
    const field = document.getElementById(fieldId);
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
        return field.value;
    return field?.textContent ?? null;
}

export function panelListItemFieldInPage(
    _body: Element,
    field: PanelListItemField,
): ListItemFieldState {
    const item = [...document.querySelectorAll(".bio-properties-panel-collapsible-entry")].find(
        (entry) => entry.getAttribute("data-entry-id") === field.listItemId,
    );
    const input = document.getElementById(field.fieldId);
    const active = document.activeElement;
    const focus =
        input !== null && active === input
            ? "field"
            : active === null || active === document.body
              ? "body"
              : active.closest(".djs-container")
                ? "canvas"
                : active.closest(".bio-properties-panel")
                  ? "panel"
                  : "elsewhere";
    return {
        listItemOpen: item?.classList.contains("open") ?? false,
        focus,
        fieldValue:
            input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement
                ? input.value
                : null,
    };
}

interface PeerWatchState {
    sighting: PeerChangeSighting | null;
    stop(): void;
}

/**
 * Stamps the first mutation that draws the watched label, and the next frame
 * after it. Armed only for one change: on a 500-shape canvas a watch left
 * running would cost every later import.
 */
export function armPeerChangeWatchInPage(
    _body: Element,
    { watch, panelFieldId }: { readonly watch: PeerChangeWatch; readonly panelFieldId: string },
): void {
    const target = window as unknown as { __soakPeerWatch?: PeerWatchState };
    target.__soakPeerWatch?.stop();
    const now = () => performance.timeOrigin + performance.now();
    const squash = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, "");
    // An event's or a gateway's name is an external label, a shape of its own.
    const labelOf = (elementId: string) => {
        for (const id of [elementId, `${elementId}_label`]) {
            const text = document.querySelector(
                `.djs-element[data-element-id="${id}"] .djs-visual text`,
            )?.textContent;
            if (text) return text;
        }
        return null;
    };
    // panelFieldValueInPage's read: a serialised function cannot call it.
    const panelFieldValue = () => {
        const field = document.getElementById(panelFieldId);
        if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
            return field.value;
        return field?.textContent ?? null;
    };
    let lastPanelInputAt: number | null = null;
    let lastPanelInputValue: string | null = null;
    const onInput = (event: Event) => {
        if (!watch.panel || (event.target as Element | null)?.id !== panelFieldId) return;
        lastPanelInputAt = now();
        lastPanelInputValue = panelFieldValue();
    };
    const state: PeerWatchState = { sighting: null, stop: () => undefined };
    const observer = new MutationObserver(() => {
        if (state.sighting || squash(labelOf(watch.elementId)) !== squash(watch.label)) return;
        state.sighting = {
            domAt: now(),
            paintedAt: null,
            ...(watch.panel ? { lastPanelInputAt, lastPanelInputValue } : {}),
        };
        observer.disconnect();
        // The mutation can fire mid-import, before the selection is put back: read the panel as painted.
        requestAnimationFrame(() =>
            setTimeout(() => {
                if (!state.sighting) return;
                state.sighting = {
                    ...state.sighting,
                    paintedAt: now(),
                    ...(watch.panel
                        ? { panelValue: panelFieldValue(), oursLabel: labelOf(watch.panel.oursId) }
                        : {}),
                };
            }, 0),
        );
    });
    state.stop = () => {
        observer.disconnect();
        document.removeEventListener("input", onInput, true);
    };
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    document.addEventListener("input", onInput, true);
    target.__soakPeerWatch = state;
}

export function peerChangeSightingInPage(): PeerChangeSighting | null {
    return (
        (window as unknown as { __soakPeerWatch?: PeerWatchState }).__soakPeerWatch?.sighting ??
        null
    );
}

/** The element's drawn label, its external label's for an event or a gateway. */
export function drawnLabelInPage(_body: Element, elementId: string): string | null {
    for (const id of [elementId, `${elementId}_label`]) {
        const text = document.querySelector(
            `.djs-element[data-element-id="${id}"] .djs-visual text`,
        )?.textContent;
        if (text) return text;
    }
    return null;
}

export function pageNowInPage(): number {
    return performance.timeOrigin + performance.now();
}

/** diagram-js's zoom: the scale of the canvas's viewport group, not the minimap's. */
export function canvasScaleInPage(): number {
    const viewport = document.querySelector<SVGGElement>(".djs-container > svg > .viewport");
    return viewport?.transform.baseVal.consolidate()?.matrix.a ?? 1;
}

/** The elements' hit boxes as one box, the canvas's, and those of what covers it. */
export function revealLayoutInPage(
    _body: Element,
    elementIds: readonly string[],
): {
    readonly elements: ScreenBox | null;
    readonly container: ScreenBox | null;
    readonly cover: CanvasCover;
} {
    const boxOf = (selector: string): ScreenBox | null => {
        const rect = document.querySelector(selector)?.getBoundingClientRect();
        return rect
            ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
            : null;
    };
    const boxes = elementIds
        .map((id) => boxOf(`.djs-element[data-element-id="${id}"] > .djs-hit`))
        .filter((box): box is ScreenBox => box !== null);
    const elements =
        boxes.length === elementIds.length
            ? {
                  left: Math.min(...boxes.map((box) => box.left)),
                  top: Math.min(...boxes.map((box) => box.top)),
                  right: Math.max(...boxes.map((box) => box.right)),
                  bottom: Math.max(...boxes.map((box) => box.bottom)),
              }
            : null;
    return {
        elements,
        container: boxOf(".djs-container"),
        cover: { palette: boxOf(".djs-palette"), readOnlyBanner: boxOf(".read-only-banner") },
    };
}

/** A point of bare canvas from which a pan by `dx`, `dy` stays inside `free`; diagram-js pans on a drag there. */
export function emptyCanvasPointInPage(
    _body: Element,
    { free, dx, dy }: { readonly free: ScreenBox; readonly dx: number; readonly dy: number },
): { readonly x: number; readonly y: number } | null {
    const canvas = document.querySelector(".djs-container > svg");
    for (let row = 0; row <= 10; row++) {
        for (let column = 0; column <= 10; column++) {
            const x = free.left + ((free.right - free.left) * column) / 10;
            const y = free.top + ((free.bottom - free.top) * row) / 10;
            const end = { x: x + dx, y: y + dy };
            if (end.x < free.left || end.x > free.right || end.y < free.top || end.y > free.bottom)
                continue;
            // The grid's pattern is bare canvas too.
            const hit = document.elementFromPoint(x, y);
            if (hit && canvas?.contains(hit) && !hit.closest(".djs-element")) return { x, y };
        }
    }
    return null;
}
