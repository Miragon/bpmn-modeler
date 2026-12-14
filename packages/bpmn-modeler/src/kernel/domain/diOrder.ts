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
    /** The DI this one had to follow when the file was opened: the file's order between them stands. */
    readonly followedOnOpen: (di: Di) => readonly Di[];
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
 * after it, unless the file already had it there. That repair is worked out
 * again on every export and never remembered, so an undo gives the file's
 * order back.
 */
export function diOrderOnExport<Di>(
    remembered: readonly Di[],
    plane: PlaneAtExport<Di>,
): DiOrderOnExport<Di> {
    const known = new Set(remembered);
    const origin = (di: Di) => rememberedOrigin(di, known, plane);
    const kept = withNewDi(remembered, plane, origin);
    return { remembered: kept, written: repaired(kept, plane, origin) };
}

/**
 * The remembered DI a type change, or a chain of them between two exports,
 * started from; the DI itself when it is remembered.
 */
function rememberedOrigin<Di>(
    di: Di,
    known: ReadonlySet<Di>,
    plane: PlaneAtExport<Di>,
): Di | undefined {
    const visited = new Set<Di>();
    for (
        let at: Di | undefined = di;
        at !== undefined && !visited.has(at);
        at = plane.replaced(at)
    ) {
        if (known.has(at)) return at;
        visited.add(at);
    }
    return undefined;
}

const FIRST = Symbol("first");

/**
 * The remembered order with every DI it lacks placed right after the
 * remembered DI it replaced, or else right after its canvas predecessor.
 */
function withNewDi<Di>(
    remembered: readonly Di[],
    plane: PlaneAtExport<Di>,
    origin: (di: Di) => Di | undefined,
): readonly Di[] {
    const known = new Set(remembered);
    const following = new Map<Di | typeof FIRST, Di[]>();
    plane.canvasOrder.forEach((di, index) => {
        if (known.has(di)) return;
        const anchor = origin(di) ?? (index === 0 ? FIRST : plane.canvasOrder[index - 1]);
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
 * it must follow when that one comes later and the file did not already have
 * it so. A place is a path: a moved DI extends the place of the DI it follows
 * by its own index, so it sorts right after it, and DI moved after the same
 * one keep their remembered order.
 */
function repaired<Di>(
    kept: readonly Di[],
    plane: PlaneAtExport<Di>,
    origin: (di: Di) => Di | undefined,
): readonly Di[] {
    const index = new Map(kept.map((di, at) => [di, at]));
    const onCanvas = new Set(plane.canvasOrder);
    const followedOnOpen = (di: Di, before: Di) => {
        const fileDi = origin(di);
        const fileBefore = origin(before);
        return (
            fileDi !== undefined &&
            fileBefore !== undefined &&
            plane.followedOnOpen(fileDi).includes(fileBefore)
        );
    };
    const places = new Map<Di, Place>();
    const placeOf = (di: Di): Place => {
        const known = places.get(di);
        if (known) return known;
        const own = [index.get(di)!];
        const latest = plane
            .mustFollow(di)
            .filter((before) => onCanvas.has(before) && !followedOnOpen(di, before))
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
