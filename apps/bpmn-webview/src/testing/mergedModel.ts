/** Checks of a model text a line merge wrote, which no single side wrote. */

const MODEL_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
const BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI";
const DC_NS = "http://www.omg.org/spec/DD/20100524/DC";
const DI_NS = "http://www.omg.org/spec/DD/20100524/DI";

export function isWellFormed(xml: string): boolean {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    return parsed.getElementsByTagName("parsererror").length === 0;
}

/** Every sequence flow's first and last waypoint touch its source's and target's bounds. */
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
    for (const flow of parsed.getElementsByTagNameNS(MODEL_NS, "sequenceFlow")) {
        flows.set(flow.getAttribute("id") ?? "", {
            source: flow.getAttribute("sourceRef") ?? "",
            target: flow.getAttribute("targetRef") ?? "",
        });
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
        const waypoints = [...edge.getElementsByTagNameNS(DI_NS, "waypoint")];
        return (
            flow !== undefined &&
            touches(waypoints[0], flow.source) &&
            touches(waypoints[waypoints.length - 1], flow.target)
        );
    });
}

const XMLNS_NS = "http://www.w3.org/2000/xmlns/";

/** An element's own content: its attributes and children, each child with an id cut to `#id`. */
interface OwnContent {
    readonly attributes: ReadonlyMap<string, string>;
    readonly children: readonly string[];
    readonly key: string;
}

type Occurrence = OwnContent | "absent" | "twice";

/**
 * The ids of the elements, model and DI alike, whose own content in `merged`
 * is not what the two edits allow: `local`'s where only it changed the
 * element, `peer`'s where only the peer did, `base`'s where neither did. Where
 * both did, either side's, or both changes combined: each attribute from the
 * side that changed it, each child as either side added or removed it, each
 * side's child order kept, and no second child of a kind every side holds at
 * most once. An id missing or held twice is flagged too. `undefined` when a
 * text does not parse.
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
    return (
        typeof base === "object" &&
        typeof local === "object" &&
        typeof peer === "object" &&
        typeof merged === "object" &&
        combinesBoth(base, local, peer, merged)
    );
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
    const attributeNames = new Set(
        [base, local, peer, merged].flatMap((own) => [...own.attributes.keys()]),
    );
    for (const name of attributeNames) {
        const [b, l, p, m] = [base, local, peer, merged].map((own) => own.attributes.get(name));
        if (!threeWayAllows(b, l, p, m)) return false;
    }
    const tokens = new Set([...base.children, ...local.children, ...peer.children]);
    for (const token of [...tokens, ...merged.children]) {
        const [b, l, p, m] = [base, local, peer, merged].map((own) => countOf(own.children, token));
        // A child both added alike goes in once or, at two places, twice.
        const allowed = l === b ? [p] : p === b ? [l] : [l + p - b, ...(l === p ? [l] : [])];
        if (!allowed.includes(m)) return false;
    }
    return (
        keepsOrderOf(local.children, merged.children) &&
        keepsOrderOf(peer.children, merged.children) &&
        !doublesASingleChild([base, local, peer], merged)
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

// The side's children that the merge kept stand in the side's order.
function keepsOrderOf(side: readonly string[], merged: readonly string[]): boolean {
    const present = new Set(merged);
    let at = 0;
    for (const token of side.filter((candidate) => present.has(candidate))) {
        at = merged.indexOf(token, at);
        if (at < 0) return false;
        at++;
    }
    return true;
}

function doublesASingleChild(sides: readonly OwnContent[], merged: OwnContent): boolean {
    const kinds = new Set(merged.children.map(kindOf).filter((kind) => kind !== undefined));
    return [...kinds].some(
        (kind) =>
            countOfKind(merged.children, kind) > 1 &&
            sides.every((side) => countOfKind(side.children, kind) <= 1),
    );
}

function countOfKind(children: readonly string[], kind: string): number {
    return children.filter((child) => kindOf(child) === kind).length;
}

// An element child's tag; an id child or a text has no kind here.
function kindOf(token: string): string | undefined {
    return token.startsWith("<") ? token.slice(0, token.indexOf(" ")) : undefined;
}

function occurrenceIn(contents: ReadonlyMap<string, OwnContent[]>, id: string): Occurrence {
    const found = contents.get(id) ?? [];
    if (found.length === 0) return "absent";
    return found.length > 1 ? "twice" : found[0];
}

function ownContents(xml: string): Map<string, OwnContent[]> | undefined {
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
    const children = [...element.childNodes].flatMap((child) => childToken(child));
    const sortedAttributes = [...attributes].sort(([a], [b]) => a.localeCompare(b));
    const key = `${tagOf(element)} ${JSON.stringify(sortedAttributes)} ${JSON.stringify(children)}`;
    return { attributes, children, key };
}

function childToken(node: Node): string[] {
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
        const text = node.textContent?.trim() ?? "";
        return text ? [`"${text}`] : [];
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    const element = node as Element;
    const id = element.getAttribute("id");
    return [id === null ? ownContentOf(element).key : `#${id}`];
}

function tagOf(element: Element): string {
    return `<{${element.namespaceURI ?? ""}}${element.localName}`;
}
