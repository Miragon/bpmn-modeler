/**
 * External labels of a model text, judged against the text one bpmn-js wrote
 * after playing both edits of a crossing: a label's place is its centre x and
 * its top, which a re-measure of its text keeps, and its size is apart.
 */

import { BPMNDI_NS, type Box, boxOf, DC_NS, DI_NS } from "./mergedModel";

// bpmn-js places an event's label 7 px below it; a gateway's hand-placed label sits 16 px above it.
const FAR_GAP_PX = 20;

interface Point {
    readonly x: number;
    readonly y: number;
}

interface Labelled {
    readonly label: Box;
    readonly owner: Box | undefined;
    readonly route: readonly Point[] | undefined;
}

/** Element ids of the labels that differ between the merge and the play, apart by how. */
export interface LabelsOffPlay {
    /** The centre x or the top is off. */
    readonly displaced: string[];
    /** Only the size is off. */
    readonly resized: string[];
    /** The merge holds a label the play does not. */
    readonly unmatched: string[];
    /** The play holds a label the merge does not. */
    readonly missing: string[];
}

/** Each external label's bounds, by the id of the element it names. */
export function labelBoxesOf(xml: string): Map<string, Box> {
    return new Map([...labelledOf(xml)].map(([id, labelled]) => [id, labelled.label]));
}

/** Each external label's centre less its owner's: a shape's, or the box of an edge's waypoints. */
export function labelOffsetsFromOwners(xml: string): Map<string, Point> {
    const offsets = new Map<string, Point>();
    for (const [id, { label, owner, route }] of labelledOf(xml)) {
        const box = owner ?? (route && route.length > 0 ? routeBox(route) : undefined);
        if (!box) continue;
        offsets.set(id, {
            x: centreX(label) - centreX(box),
            y: label.y + label.height / 2 - (box.y + box.height / 2),
        });
    }
    return offsets;
}

export function labelsOffPlay(merged: string, played: string, tolerancePx = 1): LabelsOffPlay {
    const [mergedLabels, playedLabels] = [labelBoxesOf(merged), labelBoxesOf(played)];
    const off: LabelsOffPlay = { displaced: [], resized: [], unmatched: [], missing: [] };
    const near = nearWithin(tolerancePx);
    for (const [id, label] of mergedLabels) {
        const play = playedLabels.get(id);
        if (!play) {
            off.unmatched.push(id);
        } else if (!near(centreX(label), centreX(play)) || !near(label.y, play.y)) {
            off.displaced.push(id);
        }
    }
    off.resized.push(
        ...labelsOfOtherSize(mergedLabels, playedLabels, tolerancePx).filter(
            (id) => !off.displaced.includes(id),
        ),
    );
    off.missing.push(...[...playedLabels.keys()].filter((id) => !mergedLabels.has(id)));
    return off;
}

const nearWithin = (tolerancePx: number) => (a: number, b: number) =>
    Math.abs(a - b) <= tolerancePx;

function labelsOfOtherSize(
    merged: ReadonlyMap<string, Box>,
    played: ReadonlyMap<string, Box>,
    tolerancePx = 1,
): string[] {
    const near = nearWithin(tolerancePx);
    return [...merged].flatMap(([id, label]) => {
        const play = played.get(id);
        const same = !play || (near(label.width, play.width) && near(label.height, play.height));
        return same ? [] : [id];
    });
}

/**
 * `labelsOffPlay` where one play does not show every label as the merge
 * should: the place of those of `bentFirst.ids` is judged by its play, all
 * else by `played`, the play on the peer's text. That includes every size: a
 * peer that writes text moves a label as it was measured, where bpmn-js
 * playing the peer's move measures it again.
 */
export function labelsOffPlays(
    merged: string,
    played: string,
    bentFirst: { readonly played: string; readonly ids: ReadonlySet<string> },
): LabelsOffPlay {
    const off = labelsOffPlay(merged, played);
    const offBentFirst = labelsOffPlay(merged, bentFirst.played);
    const placeOff = (kind: "displaced" | "unmatched" | "missing") => [
        ...off[kind].filter((id) => !bentFirst.ids.has(id)),
        ...offBentFirst[kind].filter((id) => bentFirst.ids.has(id)),
    ];
    const displaced = placeOff("displaced");
    return {
        displaced,
        // Not `off.resized`, which leaves out a label that only the play on the peer's text puts elsewhere.
        resized: labelsOfOtherSize(labelBoxesOf(merged), labelBoxesOf(played)).filter(
            (id) => !displaced.includes(id),
        ),
        unmatched: placeOff("unmatched"),
        missing: placeOff("missing"),
    };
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
            owner: ownBounds && boxOf(ownBounds),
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

const centreX = (box: Box) => box.x + box.width / 2;

function routeBox(route: readonly Point[]): Box {
    const xs = route.map((point) => point.x);
    const ys = route.map((point) => point.y);
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function gapToOwner({ label, owner, route }: Labelled): number {
    if (route) {
        if (route.length === 0) return 0;
        if (route.length === 1) return segmentGap(route[0], route[0], label);
        return Math.min(...route.slice(1).map((end, at) => segmentGap(route[at], end, label)));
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
