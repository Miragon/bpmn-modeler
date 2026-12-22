/** Checks of a model text a line merge wrote, which no single side wrote. */

const MODEL_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
export const BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI";
export const DC_NS = "http://www.omg.org/spec/DD/20100524/DC";
export const DI_NS = "http://www.omg.org/spec/DD/20100524/DI";

/** How far a connection's end may lie outside its shape's bounds and still count as docked. */
export const DOCKING_PX = 2;

export interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** The box a `dc:Bounds` element gives. */
export function boxOf(bounds: Element): Box {
    return {
        x: Number(bounds.getAttribute("x")),
        y: Number(bounds.getAttribute("y")),
        width: Number(bounds.getAttribute("width")),
        height: Number(bounds.getAttribute("height")),
    };
}

/** Each drawn shape's own box, by the id of the element it draws. */
export function shapeBoxesOf(xml: string): Map<string, Box> {
    return shapeBoxesIn(new DOMParser().parseFromString(xml, "application/xml"));
}

function shapeBoxesIn(parsed: Document): Map<string, Box> {
    const boxes = new Map<string, Box>();
    for (const shape of parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNShape")) {
        const own = [...shape.children].find(
            (child) => child.namespaceURI === DC_NS && child.localName === "Bounds",
        );
        if (own) boxes.set(shape.getAttribute("bpmnElement") ?? "", boxOf(own));
    }
    return boxes;
}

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
    const bounds = shapeBoxesIn(parsed);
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
            x >= box.x - DOCKING_PX &&
            x <= box.x + box.width + DOCKING_PX &&
            y >= box.y - DOCKING_PX &&
            y <= box.y + box.height + DOCKING_PX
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
 * removed it, each pair of children in the order the side that reordered them
 * gave them, and no second child that holds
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

// The children of these are the whole model, so only their order can be off.
const WHOLE_MODEL_TAGS = new Set(["process", "BPMNPlane"]);
const LOGGED_TEXT_LENGTH = 1500;

/**
 * The element `id` as each of `texts` writes it, cut to a loggable length, to
 * explain why a merge misplaced it; `undefined` for a process or a plane.
 */
export function elementTexts<Name extends string>(
    id: string,
    texts: Readonly<Record<Name, string>>,
): Record<Name, string> | undefined {
    const written = {} as Record<Name, string>;
    for (const [name, text] of Object.entries(texts) as Array<[Name, string]>) {
        const parsed = new DOMParser().parseFromString(text, "application/xml");
        const element = [...parsed.getElementsByTagName("*")].find(
            (candidate) => candidate.getAttribute("id") === id,
        );
        if (element && WHOLE_MODEL_TAGS.has(element.localName)) return undefined;
        written[name] = element?.outerHTML.slice(0, LOGGED_TEXT_LENGTH) ?? "(absent)";
    }
    return written;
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
        keepsChangedOrder(base, local, peer, merged) &&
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

/**
 * Each pair of the merge's children stands in the order of the side that
 * changed that pair's order against the base, either side's where both did,
 * the base's where neither did; a pair the base lacks in a side's order where
 * a side holds both. A pair of which one side alone placed one child anew and
 * the other side alone the other stands either way: neither side saw both where
 * they are now.
 */
function keepsChangedOrder(
    base: OwnContent,
    local: OwnContent,
    peer: OwnContent,
    merged: OwnContent,
): boolean {
    const [basePlaces, localPlaces, peerPlaces] = [base, local, peer].map(firstPlaces);
    const [byLocal, byPeer] = [localPlaces, peerPlaces].map((places) =>
        placedAnew(basePlaces, places),
    );
    const onlyByLocal = (token: string) => byLocal.has(token) && !byPeer.has(token);
    const onlyByPeer = (token: string) => byPeer.has(token) && !byLocal.has(token);
    const mergedTokens = [...firstPlaces(merged).keys()];
    for (let i = 0; i < mergedTokens.length; i++) {
        for (let j = i + 1; j < mergedTokens.length; j++) {
            const [a, b] = [mergedTokens[i], mergedTokens[j]];
            if ((onlyByLocal(a) && onlyByPeer(b)) || (onlyByLocal(b) && onlyByPeer(a))) continue;
            const [inBase, inLocal, inPeer] = [basePlaces, localPlaces, peerPlaces].map((places) =>
                orderOf(places, a, b),
            );
            const changedBy = [inLocal, inPeer].filter(
                (order) => order !== undefined && order !== inBase,
            );
            const allowed =
                inBase === undefined
                    ? [inLocal, inPeer].filter((order) => order !== undefined)
                    : changedBy.length > 0
                      ? changedBy
                      : [inBase];
            if (allowed.length > 0 && !allowed.includes("before")) return false;
        }
    }
    return true;
}

/** The children a side added or moved: those outside the longest run it kept in the base's order. */
function placedAnew(
    base: ReadonlyMap<string, number>,
    side: ReadonlyMap<string, number>,
): Set<string> {
    const common = [...side.keys()].flatMap((token) => {
        const place = base.get(token);
        return place === undefined ? [] : [{ token, place }];
    });
    // Per length, the run of that length ending earliest in the base, by its last child; then each child's predecessor.
    const runEnds: number[] = [];
    const previous: Array<number | undefined> = [];
    common.forEach(({ place }, at) => {
        const longer = runEnds.findIndex((end) => common[end].place > place);
        const length = longer < 0 ? runEnds.length : longer;
        previous[at] = runEnds[length - 1];
        runEnds[length] = at;
    });
    const kept = new Set<string>();
    for (let at = runEnds.at(-1); at !== undefined; at = previous[at]) kept.add(common[at].token);
    return new Set([...side.keys()].filter((token) => !kept.has(token)));
}

function firstPlaces(own: OwnContent): Map<string, number> {
    const places = new Map<string, number>();
    own.children.forEach((child, at) => {
        if (!places.has(child.token)) places.set(child.token, at);
    });
    return places;
}

function orderOf(
    places: ReadonlyMap<string, number>,
    a: string,
    b: string,
): "before" | "after" | undefined {
    const [at, bt] = [places.get(a), places.get(b)];
    if (at === undefined || bt === undefined) return undefined;
    return at < bt ? "before" : "after";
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

const LABEL_LINES = /^[ \t]*<([\w.-]+:)?BPMNLabel\b(?:[^>]*\/>|[\s\S]*?<\/\1?BPMNLabel>)[ \t]*\n/gm;

/** The text without its DI labels, for a check that leaves them to `labelsOffPlay`. */
export function withoutLabels(xml: string): string {
    return xml.replace(LABEL_LINES, "");
}
