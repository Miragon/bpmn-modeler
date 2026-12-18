/** Which property edits of two crossing sides a merged model text kept, element by element. */

import { labelOffsetsFromOwners } from "./labelBounds";
import {
    BPMNDI_NS,
    DI_NS,
    holdsElements,
    kindsHeldOnce,
    type Occurrence,
    occurrenceIn,
    onlyChildOf,
    type OwnContent,
    ownContents,
} from "./mergedModel";

type ClashWinner = "local" | "peer" | "neither";

interface PropertyClash {
    readonly id: string;
    readonly property: string;
    readonly winner: ClashWinner;
}

export interface PropertyOutcomes {
    /** `<id>.<property>` for each property either side changed. */
    readonly changed: string[];
    /** `<side>:<id>.<property>` for a property only `side` changed (`both` alike) whose merged value is not that side's. */
    readonly lost: string[];
    /** A property both sides changed differently, and whose value the merge holds. */
    readonly clash: PropertyClash[];
}

/** What became of one property of an element both sides changed. */
export type PropertyVerdict = "kept" | "refused" | "peerWins" | "lost" | "mixed";

/** Verdicts summed over merges; `merges` counts those with an element both sides changed. */
export interface PropertyTally {
    merges: number;
    unreadable: number;
    kept: number;
    refused: number;
    peerWins: number;
    lost: number;
    mixed: number;
}

interface Sides {
    readonly base: string;
    readonly ours: string;
    readonly theirs: string;
}

// One value per text: base, local, peer, merged; `undefined` where the text lacks the property.
type Values = readonly (string | undefined)[];

interface Lost {
    readonly side: "local" | "peer" | "both";
    readonly id: string;
    readonly property: string;
}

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
const ROUTE_PROPERTY = "di.waypoint[]";
// bpmn-js re-centres a renamed label on whole pixels.
const LABEL_TOLERANCE_PX = 2;
const ROUTE_TOLERANCE_PX = 1;

// The attribute an entry without an id is known by, where every entry of its list has it.
const IDENTIFYING_ATTRIBUTES = ["{}name", "{}key", "{}target", "{}source"];

// Attributes the properties panel sets as one property: choosing a type clears them all. Kept apart
// from the merge's list (`ONE_PROPERTY_ATTRIBUTES`) so that a gap in it shows as a mix here.
const ONE_PROPERTY_GROUPS: Record<string, readonly string[]> = {
    implementation: [
        "camunda:class",
        "camunda:expression",
        "camunda:delegateExpression",
        "camunda:resultVariable",
        "camunda:type",
        "camunda:topic",
        "camunda:decisionRef",
        "camunda:decisionRefBinding",
        "camunda:decisionRefVersion",
        "camunda:decisionRefVersionTag",
        "camunda:decisionRefTenantId",
        "camunda:mapDecisionResult",
    ],
    form: [
        "camunda:formKey",
        "camunda:formRef",
        "camunda:formRefBinding",
        "camunda:formRefVersion",
    ],
    callee: [
        "calledElement",
        "camunda:calledElementBinding",
        "camunda:calledElementVersion",
        "camunda:calledElementVersionTag",
        "camunda:calledElementTenantId",
        "camunda:caseRef",
        "camunda:caseBinding",
        "camunda:caseVersion",
        "camunda:caseTenantId",
    ],
};
const GROUPED = new Set(Object.values(ONE_PROPERTY_GROUPS).flat());

/**
 * Per model element and property, whether `merged` kept each side's change.
 * A property is an attribute (those of an implementation, a form or a callee
 * together as one), the text, membership of a child with an id, a child
 * without an id that no side holds twice (whole if it holds no element, else
 * each of its own properties; a merge that holds it twice holds neither
 * side's), or a repeated child: by its `name`, `key`, `target` or `source`
 * where every one has it, by its text where it is a plain reference, else the
 * whole list in order (bend points). A DI element's properties count for the
 * model element it shows, under `di.`.
 *
 * With `played`, the text one bpmn-js wrote playing both edits, labels are
 * left to `labelsOffPlay` and a route both sides changed counts as kept where
 * it is the play's. Without it, a side's label change counts only where it
 * changed nothing else of the element (a label moved on its own), judged as
 * `di.label`, the label's offset from its owner, within 2 px. `undefined` when
 * a text does not parse.
 */
export function propertyOutcomes(
    base: string,
    local: string,
    peer: string,
    merged: string,
    played?: string,
): PropertyOutcomes | undefined {
    const judged = judge([base, local, peer, merged], played);
    if (!judged) return undefined;
    const name = (entry: { id: string; property: string }) => `${entry.id}.${entry.property}`;
    return {
        changed: judged.changed.map(name).sort(),
        lost: withoutPartsOfLostElements(
            judged.lost.map((entry) => `${entry.side}:${name(entry)}`),
        ).sort(),
        clash: judged.clash,
    };
}

/**
 * The verdict on each property of the elements both sides changed, by
 * `<id>.<property>`: `written` is the text the host wrote, `undefined` where
 * it refused the merge with a notice and kept the peer's text. Refused, our
 * change is `refused` and a property both changed differently `peerWins`.
 * Written, a change the text lacks is `lost`, also where the other side's
 * value won a property both changed, and one that holds neither side's value
 * `mixed`. `undefined` when a text does not parse.
 */
export function bothChangedVerdicts(
    sides: Sides,
    written: string | undefined,
    played?: string,
): Map<string, PropertyVerdict> | undefined {
    const merged = written ?? sides.theirs;
    const judged = judge([sides.base, sides.ours, sides.theirs, merged], written && played);
    if (!judged) return undefined;
    const both = new Set(
        [...judged.changedBy].filter(([, sides]) => sides.size === 2).map(([id]) => id),
    );
    const key = (id: string, property: string) => `${id}.${property}`;
    const lostWholes = judged.lost
        .filter((entry) => entry.property.endsWith("exists"))
        .map((entry) => key(entry.id, entry.property.slice(0, -"exists".length)));
    const lost = new Set(judged.lost.map((entry) => key(entry.id, entry.property)));
    const clash = new Map(
        judged.clash.map((entry) => [key(entry.id, entry.property), entry.winner]),
    );
    const verdicts = new Map<string, PropertyVerdict>();
    for (const { id, property } of judged.changed) {
        if (!both.has(id)) continue;
        const name = key(id, property);
        const winner = clash.get(name);
        const isLost = lost.has(name) || lostWholes.some((whole) => name.startsWith(whole));
        let verdict: PropertyVerdict;
        if (written === undefined) {
            verdict = winner ? "peerWins" : isLost ? "refused" : "kept";
        } else {
            verdict = winner === "neither" ? "mixed" : winner || isLost ? "lost" : "kept";
        }
        verdicts.set(name, verdict);
    }
    return verdicts;
}

export function emptyPropertyTally(): PropertyTally {
    return { merges: 0, unreadable: 0, kept: 0, refused: 0, peerWins: 0, lost: 0, mixed: 0 };
}

export function tallyProperties(
    tally: PropertyTally,
    verdicts: ReadonlyMap<string, PropertyVerdict> | undefined,
): void {
    if (!verdicts) {
        tally.unreadable++;
        return;
    }
    if (verdicts.size === 0) return;
    tally.merges++;
    for (const verdict of verdicts.values()) tally[verdict]++;
}

interface Judged {
    readonly changed: { id: string; property: string }[];
    /** The sides that changed anything of each element, its label included. */
    readonly changedBy: Map<string, Set<"local" | "peer">>;
    readonly lost: Lost[];
    readonly clash: PropertyClash[];
}

function judge(texts: readonly string[], played: string | undefined): Judged | undefined {
    const properties = propertiesByElement(texts);
    if (!properties) return undefined;
    const changed: { id: string; property: string }[] = [];
    const changedBy = new Map<string, Set<"local" | "peer">>();
    const lost: Lost[] = [];
    const clash: PropertyClash[] = [];
    const mark = (id: string, [b, l, p]: Values) => {
        const sides = changedBy.get(id) ?? new Set();
        if (l !== b) sides.add("local");
        if (p !== b) sides.add("peer");
        if (sides.size > 0) changedBy.set(id, sides);
    };
    const judgeBy =
        (same: (a: unknown, b: unknown) => boolean) =>
        (id: string, property: string, [b, l, p, m]: Values, sideChanged?: readonly boolean[]) => {
            const [localChanged, peerChanged] = sideChanged ?? [!same(l, b), !same(p, b)];
            if (!localChanged && !peerChanged) return;
            changed.push({ id, property });
            if (localChanged && peerChanged && !same(l, p)) {
                const winner = same(m, l) ? "local" : same(m, p) ? "peer" : "neither";
                clash.push({ id, property, winner });
                return;
            }
            const side = !peerChanged ? "local" : !localChanged ? "peer" : "both";
            if (!same(m, localChanged ? l : p)) lost.push({ side, id, property });
        };
    const exactly = judgeBy((a, b) => a === b);
    const playedRoutes = played === undefined ? undefined : routesOf(played);
    const mergedRoutes = played === undefined ? undefined : routesOf(texts[3]);
    let offsets: Map<string, { x: number; y: number }>[] | undefined;
    for (const [id, byProperty] of properties) {
        const own = [...byProperty].filter(([property]) => !property.startsWith(LABEL_PREFIX));
        const label = [...byProperty].filter(([property]) => property.startsWith(LABEL_PREFIX));
        for (const [, values] of byProperty) mark(id, values);
        for (const [property, values] of own) {
            const asPlayed =
                property === ROUTE_PROPERTY &&
                sameRoute(mergedRoutes?.get(id), playedRoutes?.get(id));
            if (asPlayed) {
                const [b, l, p] = values;
                if (l !== b || p !== b) changed.push({ id, property });
                continue;
            }
            exactly(id, property, values);
        }
        if (played !== undefined) continue;
        const movedOnlyItsLabel = (side: number) =>
            label.some(([, values]) => values[side] !== values[0]) &&
            own.every(([, values]) => values[side] === values[0]);
        const sideChanged = [movedOnlyItsLabel(1), movedOnlyItsLabel(2)];
        if (!sideChanged.some(Boolean)) continue;
        offsets ??= texts.map(labelOffsetsFromOwners);
        judgeBy(sameOffset)(
            id,
            LABEL_PROPERTY,
            offsets.map((byElement) => {
                const offset = byElement.get(id);
                return offset && `${offset.x} ${offset.y}`;
            }),
            sideChanged,
        );
    }
    return { changed, changedBy, lost, clash };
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

interface Point {
    readonly x: number;
    readonly y: number;
}

function routesOf(xml: string): Map<string, Point[]> {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    return new Map(
        [...parsed.getElementsByTagNameNS(BPMNDI_NS, "BPMNEdge")].map((edge) => [
            edge.getAttribute("bpmnElement") ?? "",
            [...edge.getElementsByTagNameNS(DI_NS, "waypoint")].map((point) => ({
                x: Number(point.getAttribute("x")),
                y: Number(point.getAttribute("y")),
            })),
        ]),
    );
}

function sameRoute(a: readonly Point[] | undefined, b: readonly Point[] | undefined): boolean {
    return (
        !!a &&
        !!b &&
        a.length === b.length &&
        a.every(
            (point, at) =>
                Math.abs(point.x - b[at].x) <= ROUTE_TOLERANCE_PX &&
                Math.abs(point.y - b[at].y) <= ROUTE_TOLERANCE_PX,
        )
    );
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
    const attributeNames = new Set(present.flatMap((own) => [...own.attributes.keys()]));
    for (const name of attributeNames) {
        if (name === ID_ATTRIBUTE || name === DI_REFERENCE || GROUPED.has(shortName(name))) {
            continue;
        }
        put(
            shortName(name),
            contents.map((own) => own?.attributes.get(name)),
        );
    }
    for (const [group, members] of Object.entries(ONE_PROPERTY_GROUPS)) {
        put(
            group,
            contents.map((own) => {
                const set = [...(own?.attributes ?? [])]
                    .filter(([name]) => members.includes(shortName(name)))
                    .map(([name, value]) => `${shortName(name)}=${value}`)
                    .sort();
                return set.length > 0 ? set.join(" ") : undefined;
            }),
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
    const identifying = IDENTIFYING_ATTRIBUTES.find((attribute) =>
        all.every((own) => own.attributes.has(attribute)),
    );
    if (identifying) {
        for (const itemName of new Set(all.map((own) => own.attributes.get(identifying)))) {
            put(
                `${name}[${itemName}]`,
                lists.map(
                    (list) =>
                        list?.find((own) => own.attributes.get(identifying) === itemName)?.key,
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
