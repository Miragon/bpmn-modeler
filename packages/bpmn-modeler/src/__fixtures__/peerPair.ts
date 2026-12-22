import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import type { Connection, Element, Shape } from "diagram-js/lib/model/Types";
import { expect } from "vitest";
import { userEvent } from "vitest/browser";
import { DIAGRAM_PATCHED } from "@miragon/bpmn-modeler-types/domain";

import { NESTED_POOL_XML } from "./peerPatchXml";
import { createModeler } from "../composition/createModeler";
import { DIAGRAM_RELOADS } from "../kernel/domain/diagramReloadsName";
import type { DiagramReloads } from "../kernel/service/diagramReloads";
import type { BpmnModelerHandle } from "../modeler/port/publicApi";
import { canvasDifferences, canvasSnapshot } from "../testing/canvasSnapshot";
import { mountWithPanel, removeMounts, settleObserver } from "../testing/surfaceMount";

/* eslint-disable @typescript-eslint/no-explicit-any -- bpmn-js services, read as the specs read them */
export type AnyService = any;

export interface Point {
    readonly x: number;
    readonly y: number;
}

export interface Modeling {
    updateLabel(element: Element, text: string): void;
    moveElements(elements: Element[], delta: Point, target?: Element): void;
    resizeShape(
        shape: Shape,
        bounds: { x: number; y: number; width: number; height: number },
    ): void;
    updateWaypoints(connection: Connection, waypoints: Point[]): void;
    updateProperties(element: Element, properties: Record<string, unknown>): void;
    appendShape(source: Shape, attrs: { type: string }): Shape;
}

const opened: BpmnModelerHandle[] = [];
/** What the modelers reported to `onError` and `onWarning` since the last `closePairs`. */
export const reported: unknown[] = [];
export const warned: string[] = [];

/** For `afterEach`: destroys every modeler `openModeler` opened. */
export async function closePairs(): Promise<void> {
    reported.splice(0);
    warned.splice(0);
    // A scheduled context pad or panel update must not outlive the surface.
    await settleObserver();
    for (const modeler of opened.splice(0)) modeler.destroy();
    removeMounts();
}

export async function openModeler(
    xml: string,
    width = 1200,
    height = 700,
    offscreen = false,
    engine: "c7" | "c8" = "c7",
): Promise<BpmnModelerHandle> {
    const { container, panel } = mountWithPanel(width, height);
    // The peer stays off the page, so no pointer input meant for ours reaches it.
    const left = offscreen ? "-5000px" : "0";
    container.style.left = left;
    panel.style.cssText = `position:absolute;left:${left};top:${height + 20}px;width:${width}px`;
    const modeler = await createModeler(container, {
        engine,
        propertiesPanel: { parent: panel },
        linting: false,
        // As every host has it, so an open script tab can hold its element.
        capabilities: { scripting: { openScriptEditor: () => {}, scriptSourceChanged: () => {} } },
        onError: (error) => reported.push(error),
        onWarning: (message) => warned.push(message),
    });
    opened.push(modeler);
    await modeler.loadDiagram(xml);
    await settleObserver();
    return modeler;
}

/** The drilldown buttons and the like, by the element each hangs on. */
export function overlaysOf(modeler: BpmnModelerHandle): string[] {
    const overlays = modeler.getService<AnyService>("overlays");
    return modeler
        .getService<ElementRegistry>("elementRegistry")
        .getAll()
        .flatMap((element) =>
            overlays.get({ element }).map(({ type }: AnyService) => `${element.id} ${type}`),
        )
        .sort();
}

/** The ids of `text` a new element could still get, which would double them. */
export function unclaimedIds(modeler: BpmnModelerHandle, text: string): string[] {
    const { ids } = modeler.getService<AnyService>("moddle");
    return [...text.matchAll(/ id="([^"]+)"/g)]
        .map(([, id]) => id!)
        .filter((id) => !ids.assigned(id));
}

/** Our editor and a peer that edits the same document through its own modeling. */
export class Pair {
    readonly imports: string[] = [];
    readonly patches: string[] = [];
    readonly commandStackChanges: string[] = [];

    private constructor(
        readonly local: BpmnModelerHandle,
        readonly peer: BpmnModelerHandle,
        private readonly engine: "c7" | "c8",
    ) {
        const eventBus = this.service<EventBus>("eventBus");
        // `void`: diagram-js ends an event at the first listener that returns a value.
        eventBus.on("import.done", () => void this.imports.push("import.done"));
        eventBus.on(DIAGRAM_PATCHED, () => void this.patches.push(DIAGRAM_PATCHED));
        eventBus.on("commandStack.changed", () => void this.commandStackChanges.push("changed"));
    }

    static async open(
        xml = NESTED_POOL_XML,
        size?: { width: number; height: number },
        engine: "c7" | "c8" = "c7",
    ): Promise<Pair> {
        const local = await openModeler(xml, size?.width, size?.height, false, engine);
        const text = await local.exportDiagram();
        await local.reloadDiagram(text);
        const peer = await openModeler(text, 600, 400, true, engine);
        return new Pair(local, peer, engine);
    }

    service<S>(name: string): S {
        return this.local.getService<S>(name);
    }

    element<E = Shape>(id: string): E {
        return this.service<ElementRegistry>("elementRegistry").get(id) as E;
    }

    drawnText(id: string): string {
        return this.service<ElementRegistry>("elementRegistry").getGraphics(id)?.textContent ?? "";
    }

    /** The peer's text after `edit` through its modeling, by element id. */
    async peerText(edit: (modeling: Modeling, element: (id: string) => AnyService) => void) {
        const registry = this.peer.getService<ElementRegistry>("elementRegistry");
        edit(this.peer.getService<Modeling>("modeling"), (id) => registry.get(id));
        return this.peer.exportDiagram();
    }

    /** Reloads `text` and tells how the surface took it. */
    async reload(text: string): Promise<DiagramReloads["lastReload"]> {
        this.imports.splice(0);
        this.patches.splice(0);
        await this.local.reloadDiagram(text);
        return this.service<DiagramReloads>(DIAGRAM_RELOADS).lastReload;
    }

    /** Our own serialization of `text`, which the export must equal after a patch. */
    async ourSerialization(text: string): Promise<string> {
        const moddle = this.service<AnyService>("moddle");
        const { rootElement } = await moddle.fromXML(text, "bpmn:Definitions");
        return (await moddle.toXML(rootElement, { format: true })).xml;
    }

    /** Our export equals our serialization of `text`, and the canvas a fresh import of it. */
    async expectAsImported(text: string): Promise<void> {
        expect(await this.local.exportDiagram()).toBe(await this.ourSerialization(text));
        const fresh = await openModeler(text, 600, 400, true, this.engine);
        expect(canvasDifferences(canvasSnapshot(this.local), canvasSnapshot(fresh))).toEqual([]);
        expect(overlaysOf(this.local)).toEqual(overlaysOf(fresh));
        expect(unclaimedIds(this.local, text)).toEqual([]);
    }
}

/** Types into the panel's name field of `id` with the focus in it, leaving the value in the input debounce. */
export async function typeInPanel(pair: Pair, id: string, text: string): Promise<void> {
    pair.local.selection.selectElementsByIds([id]);
    const name = pair.element(id).businessObject.name;
    const field = () => document.querySelector<HTMLTextAreaElement>("#bio-properties-panel-name");
    await expect.poll(() => field()?.value).toBe(name);
    field()!
        .closest(".bio-properties-panel-group")
        ?.querySelector<HTMLElement>(".bio-properties-panel-group-header:not(.open)")
        ?.click();
    await expect.poll(() => field()!.getClientRects().length).toBeGreaterThan(0);
    field()!.focus();
    field()!.value = text;
    field()!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(pair.local.hasPendingInput()).toBe(true);
}

// Inside the default browser viewport, which pointer input cannot leave.
export const DRAG_CANVAS = { width: 400, height: 560 };

/** Presses on the element and drags it past the move threshold, by real pointer input. */
export async function pressAndMove(pair: Pair, id: string): Promise<Point> {
    const canvas = pair.service<Canvas>("canvas");
    const shape = pair.element(id);
    canvas.viewbox({ x: shape.x - 100, y: shape.y - 100, width: 400, height: 560 });
    const viewbox = canvas.viewbox();
    const box = canvas.getContainer().getBoundingClientRect();
    const start = {
        x: box.left + (shape.x + shape.width / 2 - viewbox.x) * viewbox.scale,
        y: box.top + (shape.y + shape.height / 2 - viewbox.y) * viewbox.scale,
    };
    await userEvent.pointer([{ coords: start, keys: "[MouseLeft>]" }]);
    for (let step = 1; step <= 4; step++) {
        await userEvent.pointer([{ coords: { x: start.x + step * 10, y: start.y } }]);
    }
    return start;
}
