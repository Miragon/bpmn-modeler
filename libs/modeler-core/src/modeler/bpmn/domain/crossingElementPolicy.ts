import type {
    ElementState,
    ElementVersion,
    MergeElement,
    MergeResolution,
    MergeSide,
} from "@miragon/bpmn-modeler-merge";

const PLACING_PROPERTIES: ReadonlySet<string> = new Set([
    "sourceRef",
    "targetRef",
    "attachedToRef",
    "processRef",
]);

/**
 * The side whose version a per-property merge of an element must start from:
 * a hand merge keeps its side's edge ends, host, process, parent and lanes, so
 * the side that changed them. The peer's where neither did; undefined where
 * both changed them differently, which only one can win.
 */
export function structureSideOf(element: MergeElement): MergeSide | undefined {
    const { base, current, incoming } = element.versions;
    if (!base || !current || !incoming) return undefined;
    const [baseKey, currentKey, incomingKey] = [base, current, incoming].map(structureKeyOf);
    if (incomingKey === baseKey || incomingKey === currentKey) return "current";
    return currentKey === baseKey ? "incoming" : undefined;
}

function structureKeyOf(version: ElementVersion): string {
    const placing = version.references
        .filter(({ property }) => PLACING_PROPERTIES.has(property.slice(property.indexOf("#") + 1)))
        .map(({ property, target, targetPart }) => `${property}=${target}/${targetPart ?? ""}`)
        .sort();
    return JSON.stringify([
        version.parent ?? null,
        version.container ?? null,
        version.lanes,
        placing,
    ]);
}

const CHANGED_BY_INCOMING: ReadonlySet<ElementState> = new Set<ElementState>([
    "takenFromIncoming",
    "addedByIncoming",
    "removedByIncoming",
    "bothChanged",
    "bothAdded",
    "removedAndChanged",
    "changedAndRemoved",
    "onlyInIncoming",
    "differs",
]);

/** Whether the resolution keeps anything the page changed: an element or a drawing from its side, or a hand merge. */
export function keepsPageChanges(
    elements: readonly MergeElement[],
    resolution: MergeResolution,
    handMerged: ReadonlySet<string>,
): boolean {
    return elements.some(({ id, state, layout }) => {
        const contentKept =
            CHANGED_BY_INCOMING.has(state) &&
            (resolution.elements[id] === "incoming" || handMerged.has(id));
        const layoutKept =
            (layout === "takenFromIncoming" || layout === "bothChanged") &&
            resolution.layout[id] === "incoming";
        return contentKept || layoutKept;
    });
}

export interface LayoutClashes {
    /** Drawn from the peer's side where the page drew it differently: the page's drawing is lost, the user is told. */
    readonly peerWon: readonly string[];
    /** Drawn from the page's side where the peer drew it differently: the Git merge's layout leader overrode the peer. */
    readonly pageWon: readonly string[];
}

/** The elements both sides drew differently, by the side whose whole drawing the resolution takes. */
export function layoutClashesOf(
    elements: readonly MergeElement[],
    resolution: MergeResolution,
    drawnAlike: (id: string) => boolean,
): LayoutClashes {
    const clashing = elements.filter(
        ({ id, layout }) =>
            layout === "bothChanged" && resolution.layout[id] !== undefined && !drawnAlike(id),
    );
    return {
        peerWon: clashing
            .filter(({ id }) => resolution.layout[id] === "current")
            .map(({ id }) => id),
        pageWon: clashing
            .filter(({ id }) => resolution.layout[id] === "incoming")
            .map(({ id }) => id),
    };
}
