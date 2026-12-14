/*
 * The order an export writes a plane's DI elements in. bpmn-js rewrites every
 * plane into canvas order on save while its import ignores DI order, so a drag
 * moved the shape's block and a reopen moved it back. The export keeps the
 * order the file had instead.
 */

/** A plane's DI elements as the canvas holds them when an export starts. */
export interface PlaneAtExport<Di> {
    /** The DI elements the export writes, in canvas order: what stock bpmn-js writes. */
    readonly canvasOrder: readonly Di[];
    /** The DI elements this one must come after: its canvas container's and its host's. */
    readonly mustFollow: (di: Di) => readonly Di[];
    /** The DI that this one replaced in a type change, whose place it takes. */
    readonly replaced: (di: Di) => Di | undefined;
}

export interface DiOrderOnExport<Di> {
    /** The order to keep for the next export: the given one with this export's new DI placed in it. */
    readonly remembered: readonly Di[];
    /** The order the export writes. */
    readonly written: readonly Di[];
}

/**
 * The plane's order for an export: each DI keeps its remembered place, and a
 * DI that now lies in a container or on a host whose DI comes later goes right
 * after it. That repair is worked out again on every export and never
 * remembered, so an undo gives the file's order back.
 */
export function diOrderOnExport<Di>(
    remembered: readonly Di[],
    plane: PlaneAtExport<Di>,
): DiOrderOnExport<Di> {
    const kept = withNewDi(remembered, plane);
    return { remembered: kept, written: repaired(kept, plane) };
}

const FIRST = Symbol("first");

/**
 * The remembered order with every DI it lacks placed right after the DI it
 * replaced, or else right after its canvas predecessor.
 */
function withNewDi<Di>(remembered: readonly Di[], plane: PlaneAtExport<Di>): readonly Di[] {
    const known = new Set<Di | undefined>(remembered);
    const following = new Map<Di | typeof FIRST, Di[]>();
    plane.canvasOrder.forEach((di, index) => {
        if (known.has(di)) return;
        const replaced = plane.replaced(di);
        const anchor = known.has(replaced)
            ? replaced!
            : index === 0
              ? FIRST
              : plane.canvasOrder[index - 1];
        following.set(anchor, [...(following.get(anchor) ?? []), di]);
    });
    const order: Di[] = [];
    const appendFrom = (anchor: Di | typeof FIRST) => {
        const pending = [...(following.get(anchor) ?? [])].reverse();
        for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
            order.push(next);
            // A new DI leads at most its canvas successor: only a remembered DI can be replaced.
            pending.push(...(following.get(next) ?? []));
        }
    };
    appendFrom(FIRST);
    for (const di of remembered) {
        order.push(di);
        appendFrom(di);
    }
    return order;
}

type Place = readonly number[];

function comparePlaces(a: Place, b: Place): number {
    for (let index = 0; index < Math.min(a.length, b.length); index++) {
        if (a[index] !== b[index]) return a[index] - b[index];
    }
    return a.length - b.length;
}

/**
 * The canvas's DI in remembered order, each moved right after the latest DI
 * it must follow when that one comes later. A place is a path: a moved DI
 * extends the place of the DI it follows by its own index, so it sorts right
 * after it, and DI moved after the same one keep their remembered order.
 */
function repaired<Di>(kept: readonly Di[], plane: PlaneAtExport<Di>): readonly Di[] {
    const index = new Map(kept.map((di, at) => [di, at]));
    const onCanvas = new Set(plane.canvasOrder);
    const places = new Map<Di, Place>();
    const placeOf = (di: Di): Place => {
        const known = places.get(di);
        if (known) return known;
        const own = [index.get(di)!];
        const latest = plane
            .mustFollow(di)
            .filter((before) => onCanvas.has(before))
            .map(placeOf)
            .sort(comparePlaces)
            .pop();
        const place =
            latest !== undefined && comparePlaces(own, latest) < 0 ? [...latest, own[0]] : own;
        places.set(di, place);
        return place;
    };
    return [...plane.canvasOrder].sort((a, b) => comparePlaces(placeOf(a), placeOf(b)));
}
