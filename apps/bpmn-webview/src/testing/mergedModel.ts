/** Checks of a model text a line merge wrote, which no single side wrote. */

const MODEL_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
const BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI";
const DC_NS = "http://www.omg.org/spec/DD/20100524/DC";
const DI_NS = "http://www.omg.org/spec/DD/20100524/DI";

export function isWellFormed(xml: string): boolean {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    return parsed.getElementsByTagName("parsererror").length === 0;
}

/**
 * Every drawn flow's first and last waypoint touch its source's and target's
 * bounds; a flow is an element with `sourceRef` and `targetRef` attributes.
 */
export function edgesTouchTheirShapes(xml: string): boolean {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const bounds = new Map<string, { x: number; y: number; width: number; height: number }>();
    for (const shape of parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNShape")) {
        const own = [...shape.children].find(
            (child) => child.namespaceURI === DC_NS && child.localName === "Bounds",
        );
        if (!own) continue;
        bounds.set(shape.getAttribute("bpmnElement") ?? "", {
            x: Number(own.getAttribute("x")),
            y: Number(own.getAttribute("y")),
            width: Number(own.getAttribute("width")),
            height: Number(own.getAttribute("height")),
        });
    }
    const flows = new Map<string, { source: string; target: string }>();
    for (const flow of parsed.getElementsByTagNameNS(MODEL_NS, "*")) {
        const source = flow.getAttribute("sourceRef");
        const target = flow.getAttribute("targetRef");
        if (source !== null && target !== null) {
            flows.set(flow.getAttribute("id") ?? "", { source, target });
        }
    }
    const touches = (point: Element | undefined, shapeId: string): boolean => {
        const box = bounds.get(shapeId);
        if (!point || !box) return false;
        const x = Number(point.getAttribute("x"));
        const y = Number(point.getAttribute("y"));
        return (
            x >= box.x - 2 &&
            x <= box.x + box.width + 2 &&
            y >= box.y - 2 &&
            y <= box.y + box.height + 2
        );
    };
    return [...parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNEdge")].every((edge) => {
        const flow = flows.get(edge.getAttribute("bpmnElement") ?? "");
        if (!flow) return true;
        const waypoints = [...edge.getElementsByTagNameNS(DI_NS, "waypoint")];
        return (
            touches(waypoints[0], flow.source) &&
            touches(waypoints[waypoints.length - 1], flow.target)
        );
    });
}

interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

// bpmn-js places an external label 7 px below an event; a gateway's hand-placed label sits 16 px above it.
const LABEL_NEAR_PX = 20;

/**
 * Every external label lies within 20 px of what it names: a shape's label of
 * the shape's bounds, an edge's label of one of its segments.
 */
export function labelsNearTheirShapes(xml: string): boolean {
    return labelsFarFromTheirShapes(xml).length === 0;
}

/** The DI ids of the labels {@link labelsNearTheirShapes} finds too far. */
export function labelsFarFromTheirShapes(xml: string): string[] {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const far: string[] = [];
    for (const shape of parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNShape")) {
        const label = labelBoxOf(shape);
        const own = boxOf(directChild(shape, DC_NS, "Bounds"));
        if (label && own && boxGap(label, own) > LABEL_NEAR_PX) far.push(shape.id);
    }
    for (const edge of parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNEdge")) {
        const label = labelBoxOf(edge);
        if (!label) continue;
        const points = [...edge.getElementsByTagNameNS(DI_NS, "waypoint")].map((point) => ({
            x: Number(point.getAttribute("x")),
            y: Number(point.getAttribute("y")),
        }));
        const nearest = Math.min(
            ...points.slice(1).map((end, index) => segmentBoxGap(points[index], end, label)),
        );
        if (!(nearest <= LABEL_NEAR_PX)) far.push(edge.id);
    }
    return far.sort();
}

/**
 * Per model element with an external label, the label's centre less its
 * shape's centre (an edge's: the centre of its bend points' box).
 */
export function externalLabelOffsets(xml: string): Map<string, { x: number; y: number }> {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const offsets = new Map<string, { x: number; y: number }>();
    const centre = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    for (const diElement of [
        ...parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNShape"),
        ...parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNEdge"),
    ]) {
        const label = labelBoxOf(diElement);
        const owner = boxOf(directChild(diElement, DC_NS, "Bounds")) ?? waypointBoxOf(diElement);
        if (!label || !owner) continue;
        const [labelCentre, ownerCentre] = [centre(label), centre(owner)];
        offsets.set(diElement.getAttribute("bpmnElement") ?? "", {
            x: labelCentre.x - ownerCentre.x,
            y: labelCentre.y - ownerCentre.y,
        });
    }
    return offsets;
}

function waypointBoxOf(edge: Element): Box | undefined {
    const points = [...edge.getElementsByTagNameNS(DI_NS, "waypoint")].map((point) => ({
        x: Number(point.getAttribute("x")),
        y: Number(point.getAttribute("y")),
    }));
    if (points.length === 0) return undefined;
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function directChild(parent: Element, namespace: string, localName: string): Element | undefined {
    return [...parent.children].find(
        (child) => child.namespaceURI === namespace && child.localName === localName,
    );
}

function labelBoxOf(diElement: Element): Box | undefined {
    const label = directChild(diElement, BPMNDI_NS, "BPMNLabel");
    return label && boxOf(directChild(label, DC_NS, "Bounds"));
}

function boxOf(bounds: Element | undefined): Box | undefined {
    if (!bounds) return undefined;
    return {
        x: Number(bounds.getAttribute("x")),
        y: Number(bounds.getAttribute("y")),
        width: Number(bounds.getAttribute("width")),
        height: Number(bounds.getAttribute("height")),
    };
}

function boxGap(a: Box, b: Box): number {
    const dx = Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width));
    const dy = Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height));
    return Math.hypot(dx, dy);
}

function segmentBoxGap(
    from: { x: number; y: number },
    to: { x: number; y: number },
    box: Box,
): number {
    // 1 px samples are exact enough against a 20 px threshold.
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y)));
    let nearest = Number.POSITIVE_INFINITY;
    for (let step = 0; step <= steps; step++) {
        const x = from.x + ((to.x - from.x) * step) / steps;
        const y = from.y + ((to.y - from.y) * step) / steps;
        nearest = Math.min(nearest, boxGap({ x, y, width: 0, height: 0 }, box));
    }
    return nearest;
}

const XMLNS_NS = "http://www.w3.org/2000/xmlns/";

/** An element's own content: its tag, attributes and children, each child with an id cut to `#id`. */
export interface OwnContent {
    readonly tag: string;
    readonly attributes: ReadonlyMap<string, string>;
    readonly children: readonly Child[];
    readonly key: string;
}

interface Child {
    readonly token: string;
    /** Set for a child element without an id, which has no entry of its own. */
    readonly content?: OwnContent;
}

export type Occurrence = OwnContent | "absent" | "twice";

/**
 * The ids of the elements, model and DI alike, whose own content in `merged`
 * is not what the two edits allow: `local`'s where only it changed the
 * element, `peer`'s where only the peer did, `base`'s where neither did. Where
 * both did, either side's, or both changes combined: the tag and each
 * attribute from the side that changed it, each child as either side added or
 * removed it, each side's child order kept, and no second child that holds
 * elements of a kind every side holds at most once. A child without an id
 * that each text holds at most once is compared by the same rule, so two
 * sides' additions may meet inside it. An id missing or held twice is flagged
 * too. `undefined` when a text does not parse.
 */
export function misplacedElements(
    base: string,
    local: string,
    peer: string,
    merged: string,
): string[] | undefined {
    const [baseOwn, localOwn, peerOwn, mergedOwn] = [base, local, peer, merged].map(ownContents);
    if (!baseOwn || !localOwn || !peerOwn || !mergedOwn) return undefined;
    const ids = new Set([
        ...baseOwn.keys(),
        ...localOwn.keys(),
        ...peerOwn.keys(),
        ...mergedOwn.keys(),
    ]);
    return [...ids]
        .filter(
            (id) =>
                !isPlaced(
                    occurrenceIn(baseOwn, id),
                    occurrenceIn(localOwn, id),
                    occurrenceIn(peerOwn, id),
                    occurrenceIn(mergedOwn, id),
                ),
        )
        .sort();
}

function isPlaced(
    base: Occurrence,
    local: Occurrence,
    peer: Occurrence,
    merged: Occurrence,
): boolean {
    const localChanged = !sameOccurrence(base, local);
    const peerChanged = !sameOccurrence(base, peer);
    if (!localChanged) return sameOccurrence(merged, peerChanged ? peer : base);
    if (!peerChanged) return sameOccurrence(merged, local);
    if (sameOccurrence(merged, local) || sameOccurrence(merged, peer)) return true;
    if (typeof local !== "object" || typeof peer !== "object" || typeof merged !== "object") {
        return false;
    }
    // Both sides added it: their additions meet in an element that was empty.
    const baseContent = base === "absent" ? emptyContent("") : base;
    return typeof baseContent === "object" && combinesBoth(baseContent, local, peer, merged);
}

function sameOccurrence(a: Occurrence, b: Occurrence): boolean {
    return typeof a === "object" && typeof b === "object" ? a.key === b.key : a === b;
}

function combinesBoth(
    base: OwnContent,
    local: OwnContent,
    peer: OwnContent,
    merged: OwnContent,
): boolean {
    if (!threeWayAllows(base.tag, local.tag, peer.tag, merged.tag)) return false;
    const attributeNames = new Set(
        [base, local, peer, merged].flatMap((own) => [...own.attributes.keys()]),
    );
    for (const name of attributeNames) {
        const [b, l, p, m] = [base, local, peer, merged].map((own) => own.attributes.get(name));
        if (!threeWayAllows(b, l, p, m)) return false;
    }
    const singleKinds = kindsHeldOnce([base, local, peer, merged]);
    for (const kind of singleKinds) {
        const [b, l, p, m] = [base, local, peer, merged].map((own) => onlyChildOf(own, kind));
        if (!isPlaced(b, l, p, m)) return false;
    }
    const tokensOf = (own: OwnContent) =>
        own.children
            .filter((child) => !child.content || !singleKinds.has(child.content.tag))
            .map((child) => child.token);
    const [baseTokens, localTokens, peerTokens, mergedTokens] = [base, local, peer, merged].map(
        tokensOf,
    );
    for (const token of new Set([...baseTokens, ...localTokens, ...peerTokens, ...mergedTokens])) {
        const [b, l, p, m] = [baseTokens, localTokens, peerTokens, mergedTokens].map((tokens) =>
            countOf(tokens, token),
        );
        // A child both added alike goes in once or, at two places, twice.
        const allowed = l === b ? [p] : p === b ? [l] : [l + p - b, ...(l === p ? [l] : [])];
        if (!allowed.includes(m)) return false;
    }
    return (
        keepsOrderOf(local, merged) &&
        keepsOrderOf(peer, merged) &&
        !doublesASingleContainer([base, local, peer], merged)
    );
}

function threeWayAllows<T>(base: T, local: T, peer: T, merged: T): boolean {
    if (local === base) return merged === peer;
    if (peer === base) return merged === local;
    return merged === local || merged === peer;
}

function countOf(items: readonly string[], item: string): number {
    return items.filter((candidate) => candidate === item).length;
}

// The tags of the children without an id that no text holds twice.
export function kindsHeldOnce(contents: readonly OwnContent[]): Set<string> {
    const kinds = new Set(contents.flatMap((own) => own.children.flatMap(kindOf)));
    return new Set(
        [...kinds].filter((kind) => contents.every((own) => countOfKind(own, kind) <= 1)),
    );
}

export function onlyChildOf(own: OwnContent, kind: string): Occurrence {
    return own.children.find((child) => child.content?.tag === kind)?.content ?? "absent";
}

// The side's children that the merge kept stand in the side's order.
function keepsOrderOf(side: OwnContent, merged: OwnContent): boolean {
    const mergedTokens = merged.children.map((child) => child.token);
    const present = new Set(mergedTokens);
    let at = 0;
    for (const child of side.children.filter((candidate) => present.has(candidate.token))) {
        at = mergedTokens.indexOf(child.token, at);
        if (at < 0) return false;
        at++;
    }
    return true;
}

// A second extensionElements or label, say; a list item, a reference or a waypoint may repeat.
function doublesASingleContainer(sides: readonly OwnContent[], merged: OwnContent): boolean {
    const containerKinds = new Set(
        merged.children
            .filter((child) => child.content && holdsElements(child.content))
            .flatMap(kindOf),
    );
    return [...containerKinds].some(
        (kind) =>
            countOfKind(merged, kind) > 1 && sides.every((side) => countOfKind(side, kind) <= 1),
    );
}

export function holdsElements(own: OwnContent): boolean {
    return own.children.some((child) => !child.token.startsWith('"'));
}

function countOfKind(own: OwnContent, kind: string): number {
    return own.children.filter((child) => child.content?.tag === kind).length;
}

function kindOf(child: Child): string[] {
    return child.content ? [child.content.tag] : [];
}

export function occurrenceIn(contents: ReadonlyMap<string, OwnContent[]>, id: string): Occurrence {
    const found = contents.get(id) ?? [];
    if (found.length === 0) return "absent";
    return found.length > 1 ? "twice" : found[0];
}

export function ownContents(xml: string): Map<string, OwnContent[]> | undefined {
    if (!isWellFormed(xml)) return undefined;
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const contents = new Map<string, OwnContent[]>();
    for (const element of parsed.getElementsByTagName("*")) {
        const id = element.getAttribute("id");
        if (id === null) continue;
        const own = ownContentOf(element);
        contents.set(id, [...(contents.get(id) ?? []), own]);
    }
    return contents;
}

function ownContentOf(element: Element): OwnContent {
    const attributes = new Map(
        [...element.attributes]
            .filter((attribute) => attribute.namespaceURI !== XMLNS_NS)
            .map((attribute) => [
                `{${attribute.namespaceURI ?? ""}}${attribute.localName}`,
                attribute.value,
            ]),
    );
    const children = [...element.childNodes].flatMap((child) => childOf(child));
    return withKey(tagOf(element), attributes, children);
}

function emptyContent(tag: string): OwnContent {
    return withKey(tag, new Map(), []);
}

function withKey(
    tag: string,
    attributes: ReadonlyMap<string, string>,
    children: readonly Child[],
): OwnContent {
    const sortedAttributes = [...attributes].sort(([a], [b]) => a.localeCompare(b));
    const tokens = children.map((child) => child.token);
    const key = `${tag} ${JSON.stringify(sortedAttributes)} ${JSON.stringify(tokens)}`;
    return { tag, attributes, children, key };
}

function childOf(node: Node): Child[] {
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
        const text = node.textContent?.trim() ?? "";
        return text ? [{ token: `"${text}` }] : [];
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    const element = node as Element;
    const id = element.getAttribute("id");
    if (id !== null) return [{ token: `#${id}` }];
    const content = ownContentOf(element);
    return [{ token: content.key, content }];
}

function tagOf(element: Element): string {
    return `<{${element.namespaceURI ?? ""}}${element.localName}`;
}
