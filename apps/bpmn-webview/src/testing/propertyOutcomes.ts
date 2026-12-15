/** Which property edits of two crossing sides a merged model text kept, element by element. */

import {
    externalLabelOffsets,
    holdsElements,
    kindsHeldOnce,
    type Occurrence,
    occurrenceIn,
    onlyChildOf,
    type OwnContent,
    ownContents,
} from "./mergedModel";

export type ClashWinner = "local" | "peer" | "neither";

export interface PropertyClash {
    readonly id: string;
    readonly property: string;
    readonly winner: ClashWinner;
}

export interface PropertyOutcomes {
    /** `<side>:<id>.<property>` for a property only `side` changed (`both` alike) whose merged value is not that side's. */
    readonly lost: string[];
    /** A property both sides changed differently, and whose value the merge holds. */
    readonly clash: PropertyClash[];
}

// One value per text: base, local, peer, merged; `undefined` where the text lacks the property.
type Values = readonly (string | undefined)[];

const PREFIXES: Record<string, string> = {
    "http://www.omg.org/spec/BPMN/20100524/MODEL": "",
    "http://www.omg.org/spec/BPMN/20100524/DI": "",
    "http://www.omg.org/spec/DD/20100524/DC": "",
    "http://www.omg.org/spec/DD/20100524/DI": "",
    "http://camunda.org/schema/1.0/bpmn": "camunda:",
    "http://camunda.org/schema/zeebe/1.0": "zeebe:",
    "http://camunda.org/schema/modeler/1.0": "modeler:",
};

const ID_ATTRIBUTE = "{}id";
const DI_REFERENCE = "{}bpmnElement";
const LABEL_PREFIX = "di.BPMNLabel.";
const LABEL_PROPERTY = "di.label";
// bpmn-js re-centres a renamed label on whole pixels.
const LABEL_TOLERANCE_PX = 2;

type Judge = (id: string, property: string, values: Values, changed?: readonly boolean[]) => void;

/**
 * Per model element and property, whether `merged` kept each side's change.
 * A property is an attribute, the text, membership of a child with an id, a
 * child without an id that no side holds twice (whole if it holds no element,
 * else each of its own properties; a merge that holds it twice holds neither
 * side's), or a repeated child: by its `name` where every one has one, by its
 * text where it is a plain reference, else the whole list in order (bend
 * points). A DI element's properties count for the model element it shows,
 * under `di.`.
 *
 * An external label's bounds follow the name and the shape, so a side's
 * label change counts only where it changed nothing else of the element (a
 * label moved on its own); it is then judged as `di.label`, the label's offset
 * from its shape, within 2 px. Other label changes are left to
 * `labelsNearTheirShapes`. `undefined` when a text does not parse.
 */
export function propertyOutcomes(
    base: string,
    local: string,
    peer: string,
    merged: string,
): PropertyOutcomes | undefined {
    const texts = [base, local, peer, merged];
    const properties = propertiesByElement(texts);
    if (!properties) return undefined;
    const lost: string[] = [];
    const clash: PropertyClash[] = [];
    const judgeBy =
        (same: (a: unknown, b: unknown) => boolean): Judge =>
        (id, property, [b, l, p, m], changed = [!same(l, b), !same(p, b)]) => {
            const [localChanged, peerChanged] = changed;
            if (!localChanged && !peerChanged) return;
            if (localChanged && peerChanged && !same(l, p)) {
                const winner = same(m, l) ? "local" : same(m, p) ? "peer" : "neither";
                clash.push({ id, property, winner });
                return;
            }
            const side = !peerChanged ? "local" : !localChanged ? "peer" : "both";
            if (!same(m, localChanged ? l : p)) lost.push(`${side}:${id}.${property}`);
        };
    const judge = judgeBy((a, b) => a === b);
    let offsets: ReturnType<typeof externalLabelOffsets>[] | undefined;
    for (const [id, byProperty] of properties) {
        const own = [...byProperty].filter(([property]) => !property.startsWith(LABEL_PREFIX));
        const label = [...byProperty].filter(([property]) => property.startsWith(LABEL_PREFIX));
        for (const [property, values] of own) judge(id, property, values);
        const movedOnlyItsLabel = (side: number) =>
            label.some(([, values]) => values[side] !== values[0]) &&
            own.every(([, values]) => values[side] === values[0]);
        const changed = [movedOnlyItsLabel(1), movedOnlyItsLabel(2)];
        if (!changed.some(Boolean)) continue;
        offsets ??= texts.map(externalLabelOffsets);
        judgeBy(sameOffset)(
            id,
            LABEL_PROPERTY,
            offsets.map((byElement) => {
                const offset = byElement.get(id);
                return offset && `${offset.x} ${offset.y}`;
            }),
            changed,
        );
    }
    return { lost: withoutPartsOfLostElements(lost).sort(), clash };
}

// An element (or its DI) lost whole is named once, by its `exists`.
function withoutPartsOfLostElements(lost: readonly string[]): string[] {
    const wholes = lost
        .filter((entry) => entry.endsWith(".exists"))
        .map((entry) => entry.slice(0, -"exists".length));
    return lost.filter(
        (entry) => entry.endsWith(".exists") || !wholes.some((whole) => entry.startsWith(whole)),
    );
}

function sameOffset(a: unknown, b: unknown): boolean {
    if (typeof a !== "string" || typeof b !== "string") return a === b;
    const [ax, ay] = a.split(" ").map(Number);
    const [bx, by] = b.split(" ").map(Number);
    return Math.abs(ax - bx) <= LABEL_TOLERANCE_PX && Math.abs(ay - by) <= LABEL_TOLERANCE_PX;
}

/** Ids of the model elements, their DI included, whose content both `local` and `peer` changed. */
export function elementsBothChanged(base: string, local: string, peer: string): Set<string> {
    const properties = propertiesByElement([base, local, peer, peer]);
    const both = new Set<string>();
    for (const [id, byProperty] of properties ?? []) {
        const values = [...byProperty.values()];
        const changedBy = (side: number) => values.some((value) => value[side] !== value[0]);
        if (changedBy(1) && changedBy(2)) both.add(id);
    }
    return both;
}

/**
 * The lines of `merged` that neither side's text holds, outside the elements
 * both sides changed: what a merge rewrote that no edit asked for. Counted by
 * line, attributed to the innermost element with an id (a DI element to the
 * model element it shows); this assumes one element tag per line, as our
 * export writes. `undefined` when a text does not parse.
 */
export function churnOutsideMergedElements(
    base: string,
    local: string,
    peer: string,
    merged: string,
): number | undefined {
    if (!propertiesByElement([base, local, peer, merged])) return undefined;
    const both = elementsBothChanged(base, local, peer);
    const written = new Set([...local.split("\n"), ...peer.split("\n")]);
    const lines = merged.split("\n");
    const owners = lineOwners(lines);
    return lines.filter((line, index) => !written.has(line) && !both.has(owners[index] ?? ""))
        .length;
}

function lineOwners(lines: readonly string[]): (string | undefined)[] {
    const open: (string | undefined)[] = [];
    return lines.map((line) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("</")) return open.pop();
        const tag = /^<([\w:.-]+)/.exec(trimmed);
        if (!tag) return open.at(-1);
        const owner =
            /\sbpmnElement="([^"]*)"/.exec(trimmed)?.[1] ??
            /\sid="([^"]*)"/.exec(trimmed)?.[1] ??
            open.at(-1);
        const closesItself = trimmed.endsWith("/>") || trimmed.includes(`</${tag[1]}>`);
        if (!closesItself) open.push(owner);
        return owner;
    });
}

function propertiesByElement(
    texts: readonly string[],
): Map<string, Map<string, Values>> | undefined {
    const contents = texts.map(ownContents);
    if (contents.some((content) => content === undefined)) return undefined;
    const all = contents as Map<string, OwnContent[]>[];
    const diByElement = all.map(diContentsByElement);
    const elementIds = new Set(
        all.flatMap((byId) => [...byId].filter(([, found]) => !found.some(isDi)).map(([id]) => id)),
    );
    const result = new Map<string, Map<string, Values>>();
    for (const id of elementIds) {
        const byProperty = new Map<string, Values>();
        flattenOccurrences(
            byProperty,
            "",
            all.map((byId) => occurrenceIn(byId, id)),
        );
        flattenOccurrences(
            byProperty,
            "di.",
            diByElement.map((byElement) => occurrenceIn(byElement, id)),
        );
        result.set(id, byProperty);
    }
    return result;
}

function isDi(own: OwnContent): boolean {
    return own.attributes.has(DI_REFERENCE);
}

function diContentsByElement(byId: ReadonlyMap<string, OwnContent[]>): Map<string, OwnContent[]> {
    const byElement = new Map<string, OwnContent[]>();
    for (const found of byId.values()) {
        for (const own of found.filter(isDi)) {
            const element = own.attributes.get(DI_REFERENCE) ?? "";
            byElement.set(element, [...(byElement.get(element) ?? []), own]);
        }
    }
    return byElement;
}

function flattenOccurrences(
    out: Map<string, Values>,
    path: string,
    occurrences: readonly Occurrence[],
): void {
    const exists = occurrences.map((occurrence) =>
        occurrence === "absent" ? undefined : occurrence === "twice" ? "twice" : "yes",
    );
    if (exists.every((value) => value === undefined)) return;
    out.set(`${path}exists`, exists);
    flatten(
        out,
        path,
        occurrences.map((occurrence) => (typeof occurrence === "object" ? occurrence : undefined)),
    );
}

function flatten(
    out: Map<string, Values>,
    path: string,
    contents: readonly (OwnContent | undefined)[],
): void {
    const present = contents.filter((own): own is OwnContent => own !== undefined);
    const put = (property: string, values: Values) => {
        if (values.some((value) => value !== undefined)) out.set(`${path}${property}`, values);
    };
    put(
        "tag",
        contents.map((own) => own && shortName(own.tag.slice(1))),
    );
    for (const name of new Set(present.flatMap((own) => [...own.attributes.keys()]))) {
        if (name === ID_ATTRIBUTE || name === DI_REFERENCE) continue;
        put(
            shortName(name),
            contents.map((own) => own?.attributes.get(name)),
        );
    }
    put("text", contents.map(textOf));
    const childIds = new Set(
        present.flatMap((own) =>
            own.children.filter((child) => child.token.startsWith("#")).map((child) => child.token),
        ),
    );
    for (const token of childIds) {
        put(
            `child{${token.slice(1)}}`,
            contents.map((own) =>
                own?.children.some((child) => child.token === token) ? "yes" : undefined,
            ),
        );
    }
    const sides = contents.slice(0, 3).filter((own): own is OwnContent => own !== undefined);
    const heldOnce = kindsHeldOnce(sides);
    const merged = contents[3];
    const kinds = new Set(
        present.flatMap((own) =>
            own.children.flatMap((child) => (child.content ? [child.content.tag] : [])),
        ),
    );
    for (const kind of kinds) {
        const name = shortName(kind.slice(1));
        if (heldOnce.has(kind) && merged && countOfKind(merged, kind) > 1) {
            put(
                name,
                contents.map((own, index) => {
                    if (index === 3) return "twice";
                    const child = own && onlyChildOf(own, kind);
                    return typeof child === "object" ? child.key : undefined;
                }),
            );
            continue;
        }
        if (heldOnce.has(kind)) {
            const only = contents.map((own) => {
                const child = own && onlyChildOf(own, kind);
                return typeof child === "object" ? child : undefined;
            });
            if (only.some((child) => child && holdsElements(child))) {
                flatten(out, `${path}${name}.`, only);
            } else {
                put(
                    name,
                    only.map((child) => child?.key),
                );
            }
            continue;
        }
        flattenRepeated(
            put,
            name,
            contents.map((own) =>
                own?.children.flatMap((child) =>
                    child.content?.tag === kind ? [child.content] : [],
                ),
            ),
        );
    }
}

function flattenRepeated(
    put: (property: string, values: Values) => void,
    name: string,
    lists: readonly (OwnContent[] | undefined)[],
): void {
    const all = lists.flatMap((list) => list ?? []);
    if (all.every((own) => own.attributes.has("{}name"))) {
        for (const itemName of new Set(all.map((own) => own.attributes.get("{}name")))) {
            put(
                `${name}[${itemName}]`,
                lists.map(
                    (list) => list?.find((own) => own.attributes.get("{}name") === itemName)?.key,
                ),
            );
        }
        return;
    }
    if (all.every((own) => own.attributes.size === 0 && !holdsElements(own))) {
        for (const text of new Set(all.map(textOf))) {
            put(
                `${name}{${text}}`,
                lists.map((list) =>
                    list?.some((own) => textOf(own) === text) ? "yes" : undefined,
                ),
            );
        }
        return;
    }
    put(
        `${name}[]`,
        lists.map((list) => list?.map((own) => own.key).join("|")),
    );
}

function countOfKind(own: OwnContent, kind: string): number {
    return own.children.filter((child) => child.content?.tag === kind).length;
}

function textOf(own: OwnContent | undefined): string | undefined {
    const text = own?.children
        .filter((child) => child.token.startsWith('"'))
        .map((child) => child.token.slice(1))
        .join(" ");
    return text || undefined;
}

// `{namespace}local` as a prefixed name; BPMN's own namespaces bare.
function shortName(qualified: string): string {
    const match = /^\{([^}]*)\}(.*)$/.exec(qualified);
    if (!match) return qualified;
    const [, namespace, local] = match;
    const prefix = PREFIXES[namespace];
    return prefix === undefined ? (namespace ? qualified : local) : `${prefix}${local}`;
}
