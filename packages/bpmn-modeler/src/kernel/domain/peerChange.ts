import {
    isModdleElement,
    type ModdleElement,
    walkContainment,
} from "@miragon/bpmn-modeler-diff/domain";

/*
 * SPIKE #2983 (not for merge): the minimal comparison of the incremental import.
 *
 * libs/bpmn-diff cannot be used for this step as it stands: `computeDiff` and
 * `elementSnapshots` take XML strings, parse them again with their own moddle
 * instances (computeDiff: twice per text, once per engine) and return ids per
 * category, not the new values; neither accepts the live definitions tree. So
 * this walks both trees with bpmn-diff's `walkContainment` and compares only
 * what a rename or a move changes. It is deliberately incomplete: the byte
 * comparison after the export is the completeness check.
 */

export interface Bounds {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface Point {
    readonly x: number;
    readonly y: number;
}

export type PeerChangeItem =
    | { readonly kind: "name"; readonly id: string; readonly name: string | undefined }
    | {
          readonly kind: "bounds";
          readonly elementId: string;
          readonly before: Bounds;
          readonly bounds: Bounds;
      }
    | {
          readonly kind: "waypoints";
          readonly elementId: string;
          readonly waypoints: readonly Point[];
      }
    | {
          readonly kind: "label";
          readonly elementId: string;
          /** The incoming `bpmndi:BPMNLabel`, parsed by the instance's moddle; `undefined` when removed. */
          readonly incomingLabel: ModdleElement | undefined;
      }
    | {
          /** Chain spike: the same members in another order (a move inside a pool re-appends to flowElements). */
          readonly kind: "order";
          readonly container: ModdleElement;
          readonly property: OrderedList;
          readonly ids: readonly string[];
      };

const ORDERED_LISTS = ["flowElements", "artifacts", "flowNodeRef"] as const;
type OrderedList = (typeof ORDERED_LISTS)[number];

export interface CompareOptions {
    /** Chain spike: report an order change of the same members instead of leaving it to the byte check. */
    readonly containmentOrder?: boolean;
}

function idsOf(value: unknown): string[] | undefined {
    return Array.isArray(value)
        ? value.filter(isModdleElement).map((member) => member.id ?? "")
        : undefined;
}

function orderItems(current: ModdleElement, next: ModdleElement): PeerChangeItem[] {
    const items: PeerChangeItem[] = [];
    for (const property of ORDERED_LISTS) {
        const currentIds = idsOf(current[property]);
        const nextIds = idsOf(next[property]);
        if (!currentIds || !nextIds || currentIds.length !== nextIds.length) continue;
        if (currentIds.every((id, index) => id === nextIds[index])) continue;
        const sameMembers = new Set(currentIds);
        if (nextIds.every((id) => sameMembers.has(id))) {
            items.push({ kind: "order", container: current, property, ids: nextIds });
        }
    }
    return items;
}

export type PeerChange =
    | {
          readonly kind: "patch";
          readonly items: readonly PeerChangeItem[];
          /** The incoming plane's shape and edge order, by `bpmnElement` id, per plane's `bpmnElement` id. */
          readonly planeOrders: ReadonlyMap<string, readonly string[]>;
      }
    | { readonly kind: "structural"; readonly reason: string };

function structural(reason: string): PeerChange {
    return { kind: "structural", reason };
}

function indexById(root: ModdleElement): Map<string, ModdleElement> {
    const byId = new Map<string, ModdleElement>();
    walkContainment(root, (element) => {
        if (typeof element.id === "string") byId.set(element.id, element);
    });
    return byId;
}

function boundsOf(value: unknown): Bounds | undefined {
    if (!isModdleElement(value)) return undefined;
    const { x, y, width, height } = value as unknown as Bounds;
    return { x, y, width, height };
}

function sameBounds(left: Bounds | undefined, right: Bounds | undefined): boolean {
    if (!left || !right) return left === right;
    return (
        left.x === right.x &&
        left.y === right.y &&
        left.width === right.width &&
        left.height === right.height
    );
}

function pointsOf(value: unknown): Point[] {
    return Array.isArray(value)
        ? value.filter(isModdleElement).map((point) => ({
              x: point.x as number,
              y: point.y as number,
          }))
        : [];
}

function samePoints(left: readonly Point[], right: readonly Point[]): boolean {
    return (
        left.length === right.length &&
        left.every((point, index) => point.x === right[index].x && point.y === right[index].y)
    );
}

function referencedId(value: unknown): string | undefined {
    return isModdleElement(value) ? value.id : undefined;
}

function labelBoundsOf(di: ModdleElement): Bounds | undefined {
    const label = di.label;
    return isModdleElement(label) ? boundsOf(label.bounds) : undefined;
}

function planeOrder(plane: ModdleElement): string[] {
    return (Array.isArray(plane.planeElement) ? plane.planeElement : [])
        .filter(isModdleElement)
        .map((di) => referencedId(di.bpmnElement) ?? "");
}

/**
 * What the incoming definitions change against the live ones, as far as a
 * rename or a move goes; `structural` for anything that adds, removes,
 * re-types or re-parents an element with an id.
 */
export function comparePeerChange(
    live: ModdleElement,
    incoming: ModdleElement,
    { containmentOrder = false }: CompareOptions = {},
): PeerChange {
    const liveById = indexById(live);
    const incomingById = indexById(incoming);
    if (liveById.size !== incomingById.size) {
        return structural(`element count ${liveById.size} -> ${incomingById.size}`);
    }
    const items: PeerChangeItem[] = [];
    const planeOrders = new Map<string, readonly string[]>();
    for (const [id, next] of incomingById) {
        const current = liveById.get(id);
        if (!current) return structural(`${id} added`);
        if (current.$type !== next.$type) return structural(`${id} changed its type`);
        const currentParent = isModdleElement(current.$parent) ? current.$parent.id : undefined;
        const nextParent = isModdleElement(next.$parent) ? next.$parent.id : undefined;
        if (currentParent !== nextParent) return structural(`${id} moved to another parent`);

        if (next.$type === "bpmndi:BPMNShape" || next.$type === "bpmndi:BPMNEdge") {
            const elementId = referencedId(next.bpmnElement);
            if (!elementId || elementId !== referencedId(current.bpmnElement)) {
                return structural(`${id} draws another element`);
            }
            if (next.$type === "bpmndi:BPMNShape") {
                const before = boundsOf(current.bounds);
                const bounds = boundsOf(next.bounds);
                if (!before || !bounds) return structural(`${id} has no bounds`);
                if (!sameBounds(before, bounds)) {
                    items.push({ kind: "bounds", elementId, before, bounds });
                }
            } else {
                const before = pointsOf(current.waypoint);
                const waypoints = pointsOf(next.waypoint);
                if (!samePoints(before, waypoints)) {
                    items.push({ kind: "waypoints", elementId, waypoints });
                }
            }
            // modeling.updateLabel writes an empty <bpmndi:BPMNLabel /> even for an embedded label.
            if (
                isModdleElement(current.label) !== isModdleElement(next.label) ||
                !sameBounds(labelBoundsOf(current), labelBoundsOf(next))
            ) {
                items.push({
                    kind: "label",
                    elementId,
                    incomingLabel: isModdleElement(next.label) ? next.label : undefined,
                });
            }
            continue;
        }
        if (next.$type === "bpmndi:BPMNPlane") {
            // The live planeElement order is stale between exports (BpmnDiOrdering
            // rewrites it from the canvas on saveXML.start), so the apply step
            // compares this order with the canvas, not with the live plane.
            planeOrders.set(referencedId(next.bpmnElement) ?? id, planeOrder(next));
            continue;
        }
        if (current.name !== next.name) {
            items.push({ kind: "name", id, name: next.name as string | undefined });
        }
        if (containmentOrder) items.push(...orderItems(current, next));
    }
    return { kind: "patch", items, planeOrders };
}
