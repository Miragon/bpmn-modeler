/**
 * External labels of a model text, judged against the text one bpmn-js wrote
 * after playing both edits of a crossing: where a label lies is read as
 * bpmn-js keeps it, by its centre x and the edge nearest its owner (the top of
 * a label below, the bottom of one above), so a re-measured text keeps its place.
 */

import { type Box, boxOf } from "./mergedModel";

const BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI";
const DC_NS = "http://www.omg.org/spec/DD/20100524/DC";
const DI_NS = "http://www.omg.org/spec/DD/20100524/DI";

// bpmn-js places an event's label 7 px below it; a gateway's hand-placed label sits 16 px above it.
const FAR_GAP_PX = 20;

interface Point {
    readonly x: number;
    readonly y: number;
}

interface Labelled {
    readonly label: Box;
    /** A shape's bounds; for an edge, the box of its waypoints. */
    readonly owner: Box | undefined;
    readonly route: readonly Point[] | undefined;
}

/** Element ids of the merged text's labels, apart by how they differ from the play. */
export interface LabelsOffPlay {
    /** The centre x or the edge nearest the owner is off. */
    readonly displaced: string[];
    /** Only the size is off. */
    readonly resized: string[];
    /** The play holds no label for the element. */
    readonly unmatched: string[];
}

/** Each external label's bounds, by the id of the element it names. */
export function labelBoxesOf(xml: string): Map<string, Box> {
    return new Map([...labelledOf(xml)].map(([id, labelled]) => [id, labelled.label]));
}

export function labelsOffPlay(merged: string, played: string, tolerancePx = 1): LabelsOffPlay {
    const playedLabels = labelledOf(played);
    const off: LabelsOffPlay = { displaced: [], resized: [], unmatched: [] };
    const near = (a: number, b: number) => Math.abs(a - b) <= tolerancePx;
    for (const [id, { label }] of labelledOf(merged)) {
        const play = playedLabels.get(id);
        if (!play) {
            off.unmatched.push(id);
            continue;
        }
        const anchor = isAbove(play) ? bottomOf : topOf;
        if (
            !near(centreX(label), centreX(play.label)) ||
            !near(anchor(label), anchor(play.label))
        ) {
            off.displaced.push(id);
        } else if (!near(label.width, play.label.width) || !near(label.height, play.label.height)) {
            off.resized.push(id);
        }
    }
    return off;
}

/** Ids of the elements whose label lies more than `gapPx` from the shape or from every segment of the edge. */
export function labelsFarFromOwners(xml: string, gapPx = FAR_GAP_PX): string[] {
    return [...labelledOf(xml)]
        .filter(([, labelled]) => gapToOwner(labelled) > gapPx)
        .map(([id]) => id)
        .sort();
}

/** The merge's far labels that neither side had far. */
export function newFarLabels(
    sides: { readonly ours: string; readonly theirs: string },
    merged: string,
): string[] {
    const sideFar = new Set([
        ...labelsFarFromOwners(sides.ours),
        ...labelsFarFromOwners(sides.theirs),
    ]);
    return labelsFarFromOwners(merged).filter((id) => !sideFar.has(id));
}

function labelledOf(xml: string): Map<string, Labelled> {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const labelled = new Map<string, Labelled>();
    for (const diElement of [
        ...parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNShape"),
        ...parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNEdge"),
    ]) {
        const labelElement = childOf(diElement, BPMNDI_NS, "BPMNLabel");
        const labelBounds = labelElement && childOf(labelElement, DC_NS, "Bounds");
        if (!labelBounds) continue;
        const route = diElement.localName === "BPMNEdge" ? routeOf(diElement) : undefined;
        const ownBounds = childOf(diElement, DC_NS, "Bounds");
        labelled.set(diElement.getAttribute("bpmnElement") ?? "", {
            label: boxOf(labelBounds),
            owner: route ? boxAround(route) : ownBounds && boxOf(ownBounds),
            route,
        });
    }
    return labelled;
}

function childOf(parent: Element, namespace: string, localName: string): Element | undefined {
    return [...parent.children].find(
        (child) => child.namespaceURI === namespace && child.localName === localName,
    );
}

function routeOf(edge: Element): Point[] {
    return [...edge.children]
        .filter((child) => child.namespaceURI === DI_NS && child.localName === "waypoint")
        .map((point) => ({
            x: Number(point.getAttribute("x")),
            y: Number(point.getAttribute("y")),
        }));
}

function boxAround(points: readonly Point[]): Box | undefined {
    if (points.length === 0) return undefined;
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function isAbove({ label, owner }: Labelled): boolean {
    return owner !== undefined && centreY(label) < centreY(owner);
}

const centreX = (box: Box) => box.x + box.width / 2;
const centreY = (box: Box) => box.y + box.height / 2;
const topOf = (box: Box) => box.y;
const bottomOf = (box: Box) => box.y + box.height;

function gapToOwner({ label, owner, route }: Labelled): number {
    if (route) {
        return Math.min(
            ...route.slice(1).map((end, at) => segmentGap(route[at], end, label)),
            Number.POSITIVE_INFINITY,
        );
    }
    return owner ? boxGap(label, owner) : 0;
}

function boxGap(a: Box, b: Box): number {
    const dx = Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width));
    const dy = Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height));
    return Math.hypot(dx, dy);
}

// Samples 1 px apart are exact enough against a 20 px gap.
function segmentGap(from: Point, to: Point, box: Box): number {
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y)));
    let nearest = Number.POSITIVE_INFINITY;
    for (let step = 0; step <= steps; step++) {
        const x = from.x + ((to.x - from.x) * step) / steps;
        const y = from.y + ((to.y - from.y) * step) / steps;
        nearest = Math.min(nearest, boxGap({ x, y, width: 0, height: 0 }, box));
    }
    return nearest;
}
