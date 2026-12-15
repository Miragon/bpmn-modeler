/** Which property edits of two crossing sides a merged model text kept, element by element. */

import {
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

/**
 * Per model element and property, whether `merged` kept each side's change.
 * A property is an attribute, the text, membership of a child with an id, a
 * child without an id that no text holds twice (whole if it holds no element,
 * else each of its own properties), or a repeated child: by its `name` where
 * every one has one, by its text where it is a plain reference, else the whole
 * list in order (bend points). A DI element's properties count for the model
 * element it shows, under `di.`. `undefined` when a text does not parse.
 */
export function propertyOutcomes(
    base: string,
    local: string,
    peer: string,
    merged: string,
): PropertyOutcomes | undefined {
    const properties = propertiesByElement([base, local, peer, merged]);
    if (!properties) return undefined;
    const lost: string[] = [];
    const clash: PropertyClash[] = [];
    for (const [id, byProperty] of properties) {
        for (const [property, [b, l, p, m]] of byProperty) {
            const localChanged = l !== b;
            const peerChanged = p !== b;
            if (!localChanged && !peerChanged) continue;
            if (localChanged && peerChanged && l !== p) {
                clash.push({
                    id,
                    property,
                    winner: m === l ? "local" : m === p ? "peer" : "neither",
                });
                continue;
            }
            const wanted = localChanged ? l : p;
            const side = !peerChanged ? "local" : !localChanged ? "peer" : "both";
            if (m !== wanted) lost.push(`${side}:${id}.${property}`);
        }
    }
    return { lost: lost.sort(), clash };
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
    const heldOnce = kindsHeldOnce(present);
    const kinds = new Set(
        present.flatMap((own) =>
            own.children.flatMap((child) => (child.content ? [child.content.tag] : [])),
        ),
    );
    for (const kind of kinds) {
        const name = shortName(kind.slice(1));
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
