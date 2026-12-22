/**
 * Typed adapter around what bpmn-js 18.33's import does for one element at a
 * time, which a patch of added elements runs outside an import:
 * - `BpmnImporter.prototype.add` draws one element from its business object and
 *   DI below a parent, with its label, host and ends, and fires
 *   `bpmnElement.added`; it reads only the canvas and the registry;
 * - `DrilldownOverlayBehavior` gives a collapsed sub-process its button on
 *   `import.render.complete` or on a command, through three underscored methods;
 * - `BaseModeler` claims every id of an imported text in `moddle.ids`;
 * - `ElementFactory` writes `isMarkerVisible` into the DI of an exclusive
 *   gateway it makes a shape for, so an export of an imported text holds it.
 * The upstream-shape test pins each.
 */

import { is } from "bpmn-js/lib/util/ModelUtil";
import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

export interface StructureImporter<E> {
    add(semantic: ModdleElement, di: ModdleElement, parent?: E): E;
    addLabel(semantic: ModdleElement, di: ModdleElement, element: E): E;
}

export interface DrilldownOverlays<E> {
    _canDrillDown(shape: E): unknown;
    _addOverlay(shape: E): void;
    _removeOverlay(shape: E): void;
}

export interface ClaimedIds {
    claim(id: string, element: unknown): void;
    unclaim(id: string): void;
}

/** Gives a sub-process shape its drilldown button when it has a plane, else takes it away. */
export function renewDrilldown<E>(overlays: DrilldownOverlays<E>, shape: E): void {
    if (overlays._canDrillDown(shape)) overlays._addOverlay(shape);
    else overlays._removeOverlay(shape);
}

/** Writes into the text's DI what drawing it writes into the live one, as an import of the text would. */
export function markAsDrawn(incoming: ModdleElement, drawn: ModdleElement): void {
    if (drawn.isMarkerVisible === true) incoming.isMarkerVisible ??= true;
}

/** The links by which the importer hangs an element on others besides its parent. */
export const ENDS = ["source", "target", "host"] as const;

/** Those of `ENDS` that `element` has; the importer draws none without. */
export const endsOf = (element: { readonly waypoints?: unknown }): (typeof ENDS)[number][] =>
    ENDS.filter((end) =>
        end === "host" ? is(element as never, "bpmn:BoundaryEvent") : Boolean(element.waypoints),
    );

/** Whether a drawn element is the shape or the plane of a sub-process. */
export const isSubProcess = (element: { readonly businessObject?: unknown }): boolean =>
    is(element as never, "bpmn:SubProcess");
