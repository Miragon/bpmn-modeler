/**
 * A model text as facts per business id, so two texts compare by what each
 * element is, not by where its lines stand. An element's children with an id
 * are their own entries and tie to it only through their `parent` fact: a
 * block that moved changes no fact. A shape's or an edge's DI counts as facts
 * of the element it draws (`di.*`).
 *
 * Facts: `tag`, `parent`, `text`, `attr:<name>` per attribute, `child:<name>`
 * per kind of child without an id (all of that kind, in order, but a node's
 * `incoming` and `outgoing` as which flows they name), `count` when
 * the id occurs more than once, and `di.id`, `di.bounds` and `di.label`
 * (`x,y,width,height`), `di.waypoints` (`x,y x,y …`), `di.attr:<name>`,
 * `di.child:<name>` and `di.count`.
 */

import { BPMNDI_NS, DC_NS } from "./mergedModel";

export type FactName = string;

export type ElementFacts = ReadonlyMap<FactName, string>;

export interface ChangedFact {
    readonly id: string;
    /** `exists` where the element is in one text only. */
    readonly fact: FactName;
}

const XMLNS_NS = "http://www.w3.org/2000/xmlns/";
// An undo in bpmn-js writes them back in another order; Camunda 7 tries a gateway's branches in the sequence flows' own.
const FLOW_REFERENCES = new Set(["incoming", "outgoing"]);
const DRAWING_TAGS = new Set(["BPMNShape", "BPMNEdge"]);

/** `undefined` when the text does not parse. */
export function elementFacts(xml: string): ReadonlyMap<string, ElementFacts> | undefined {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    if (parsed.getElementsByTagName("parsererror").length > 0) return undefined;
    const facts = new Map<string, Map<FactName, string>>();
    const factsOf = (id: string) => {
        let own = facts.get(id);
        if (!own) {
            own = new Map();
            facts.set(id, own);
        }
        return own;
    };
    for (const element of parsed.getElementsByTagName("*")) {
        const id = element.getAttribute("id");
        if (id === null) continue;
        const drawn = isDrawing(element) ? element.getAttribute("bpmnElement") : null;
        if (drawn !== null) {
            addDrawingFacts(factsOf(drawn), element);
            continue;
        }
        const own = factsOf(id);
        if (own.has("tag")) {
            own.set("count", String(Number(own.get("count") ?? "1") + 1));
            continue;
        }
        addModelFacts(own, element);
    }
    return facts;
}

/** The facts that differ between two texts' readings, element by element. */
export function changedFacts(
    before: ReadonlyMap<string, ElementFacts>,
    after: ReadonlyMap<string, ElementFacts>,
): ChangedFact[] {
    const changed: ChangedFact[] = [];
    for (const id of new Set([...before.keys(), ...after.keys()])) {
        const [was, is] = [before.get(id), after.get(id)];
        if (!was?.has("tag") !== !is?.has("tag")) {
            changed.push({ id, fact: "exists" });
            continue;
        }
        for (const fact of new Set([...(was?.keys() ?? []), ...(is?.keys() ?? [])])) {
            if (was?.get(fact) !== is?.get(fact)) changed.push({ id, fact });
        }
    }
    return changed;
}

/**
 * The facts of `merged` that are not as the side that changed them made them,
 * or as `base` held them where neither did; either side's where both did.
 * An element one side added or removed is that side's, every fact of it.
 * `undefined` when a text does not parse.
 */
export function misplacedFacts(
    base: string,
    ours: string,
    theirs: string,
    merged: string,
): ChangedFact[] | undefined {
    const [baseFacts, ourFacts, theirFacts, mergedFacts] = [base, ours, theirs, merged].map(
        elementFacts,
    );
    if (!baseFacts || !ourFacts || !theirFacts || !mergedFacts) return undefined;
    const changedBy = (side: ReadonlyMap<string, ElementFacts>) => {
        const keys = new Set<string>();
        for (const { id, fact } of changedFacts(baseFacts, side)) keys.add(`${id} ${fact}`);
        return keys;
    };
    const [oursChanged, theirsChanged] = [changedBy(ourFacts), changedBy(theirFacts)];
    const misplaced: ChangedFact[] = [];
    const ids = new Set([
        ...baseFacts.keys(),
        ...ourFacts.keys(),
        ...theirFacts.keys(),
        ...mergedFacts.keys(),
    ]);
    for (const id of ids) {
        const facts = new Set(
            [baseFacts, ourFacts, theirFacts, mergedFacts].flatMap((side) => [
                ...(side.get(id)?.keys() ?? []),
            ]),
        );
        for (const fact of ["exists", ...facts]) {
            const valueIn = (side: ReadonlyMap<string, ElementFacts>) =>
                fact === "exists"
                    ? String(side.get(id)?.has("tag") ?? false)
                    : side.get(id)?.get(fact);
            const changed = (keys: Set<string>) =>
                keys.has(`${id} ${fact}`) || keys.has(`${id} exists`);
            const allowed = [
                ...(changed(oursChanged) ? [valueIn(ourFacts)] : []),
                ...(changed(theirsChanged) ? [valueIn(theirFacts)] : []),
            ];
            const expected = allowed.length > 0 ? allowed : [valueIn(baseFacts)];
            if (!expected.includes(valueIn(mergedFacts))) misplaced.push({ id, fact });
        }
    }
    return misplaced;
}

function isDrawing(element: Element): boolean {
    return element.namespaceURI === BPMNDI_NS && DRAWING_TAGS.has(element.localName);
}

function addModelFacts(own: Map<FactName, string>, element: Element): void {
    own.set("tag", qualifiedName(element));
    own.set("parent", element.parentElement?.closest("[id]")?.getAttribute("id") ?? "");
    for (const attribute of element.attributes) {
        if (attribute.namespaceURI === XMLNS_NS || attribute.name === "id") continue;
        own.set(`attr:${attribute.name}`, attribute.value);
    }
    const text = ownText(element);
    if (text) own.set("text", text);
    for (const [kind, content] of childrenByKind(element)) own.set(`child:${kind}`, content);
}

function addDrawingFacts(own: Map<FactName, string>, drawing: Element): void {
    if (own.has("di.id")) {
        own.set("di.count", String(Number(own.get("di.count") ?? "1") + 1));
        return;
    }
    own.set("di.id", drawing.getAttribute("id") ?? "");
    for (const attribute of drawing.attributes) {
        if (attribute.namespaceURI === XMLNS_NS) continue;
        if (attribute.name === "id" || attribute.name === "bpmnElement") continue;
        own.set(`di.attr:${attribute.name}`, attribute.value);
    }
    const waypoints: string[] = [];
    for (const child of drawing.children) {
        if (child.namespaceURI === DC_NS && child.localName === "Bounds") {
            own.set("di.bounds", boundsOf(child));
        } else if (child.localName === "waypoint") {
            waypoints.push(`${child.getAttribute("x")},${child.getAttribute("y")}`);
        } else if (child.namespaceURI === BPMNDI_NS && child.localName === "BPMNLabel") {
            const bounds = [...child.children].find(
                (labelChild) => labelChild.localName === "Bounds",
            );
            own.set("di.label", bounds ? boundsOf(bounds) : "");
        } else {
            const kind = `di.child:${child.localName}`;
            own.set(kind, (own.get(kind) ?? "") + canonical(child));
        }
    }
    if (waypoints.length > 0) own.set("di.waypoints", waypoints.join(" "));
}

function boundsOf(bounds: Element): string {
    return ["x", "y", "width", "height"].map((name) => bounds.getAttribute(name)).join(",");
}

function childrenByKind(element: Element): Map<string, string> {
    const kinds = new Map<string, string[]>();
    for (const child of element.children) {
        if (child.hasAttribute("id")) continue;
        const kind = child.localName;
        kinds.set(kind, [...(kinds.get(kind) ?? []), canonical(child)]);
    }
    return new Map(
        [...kinds].map(([kind, contents]) => [
            kind,
            (FLOW_REFERENCES.has(kind) ? contents.sort() : contents).join(""),
        ]),
    );
}

function ownText(element: Element): string {
    return [...element.childNodes]
        .filter(
            (node) => node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE,
        )
        .map((node) => node.textContent?.trim() ?? "")
        .join("");
}

// Prefix-free and blind to attribute order and indentation; a descendant with an id stands as `#id`.
function canonical(element: Element): string {
    if (element.hasAttribute("id")) return `#${element.getAttribute("id")}`;
    const attributes = [...element.attributes]
        .filter((attribute) => attribute.namespaceURI !== XMLNS_NS)
        .map((attribute) => `${attribute.name}=${JSON.stringify(attribute.value)}`)
        .sort()
        .join(" ");
    const text = ownText(element);
    const children = [...element.children].map(canonical).join("");
    return `<${qualifiedName(element)} ${attributes}>${text ? JSON.stringify(text) : ""}${children}</>`;
}

function qualifiedName(element: Element): string {
    return `{${element.namespaceURI ?? ""}}${element.localName}`;
}
