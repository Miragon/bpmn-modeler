import {
    acceptHandMerge,
    buildMerged,
    computeMerge,
    cutElementText,
    handMergeScopeOf,
    keepsInText,
    MergeDecisions,
    mergeRefusalOf,
    type MergeSources,
    prepareMergeSources,
} from "@miragon/bpmn-modeler-merge";
import {
    type CrossingEditMerge,
    type CrossingEditSides,
    mergeCrossingEdit,
} from "@miragon/bpmn-modeler-shared";
import { normalizeLineEndings } from "@miragon/bpmn-modeler-types/domain";

import { keepsPageChanges, layoutClashesOf, structureSideOf } from "../../../domain/crossingElementPolicy";
import { mergeElementTexts } from "../../../domain/elementTextMerge";

// A pick can open a dangling reference elsewhere, which the next round decides.
const MAX_POLICY_ROUNDS = 3;

/** Why the element merge gave the peer the whole crossing, for the spike's counts. */
export type ElementMergeFallback =
    | "unmergeableVersions"
    | "undecidable"
    | "buildRefused"
    | "nothingOfPageKept";

export type ElementMergeOutcome = CrossingEditMerge & {
    /** Elements where the peer's value won at least one property; the user is told. */
    readonly peerWon?: readonly string[];
    readonly fallback?: ElementMergeFallback;
    /** Elements merged property by property. */
    readonly handMerged?: readonly string[];
    /** Elements whose page drawing replaced a different peer drawing (the layout leader rule). */
    readonly pageWonLayout?: readonly string[];
};

const peerWins = (fallback: ElementMergeFallback): ElementMergeOutcome => ({
    kind: "sameLines",
    fallback,
});

/** Way 1: the line merge first, the element merge where it refuses a clash. */
export async function mergeCrossingEditByElement(
    sides: CrossingEditSides,
): Promise<ElementMergeOutcome> {
    const byLine = mergeCrossingEdit(sides);
    return byLine.kind === "sameLines" ? mergeCrossingElements(sides) : byLine;
}

/**
 * Merges a crossing edit per element and property with the Git merge's
 * decisions: the peer's text is current, the page's incoming. Each conflict
 * both changed is merged property by property; any other conflict, and a
 * property both changed, keeps the peer's value.
 */
export async function mergeCrossingElements(
    sides: CrossingEditSides,
): Promise<ElementMergeOutcome> {
    const versions = {
        base: normalizeLineEndings(sides.base),
        current: normalizeLineEndings(sides.theirs),
        incoming: normalizeLineEndings(sides.ours),
    };
    let decisions: MergeDecisions;
    let sources: MergeSources;
    try {
        const [result, prepared] = await Promise.all([
            computeMerge(versions),
            prepareMergeSources(versions),
        ]);
        decisions = MergeDecisions.from(result);
        sources = prepared;
    } catch (error) {
        if (mergeRefusalOf(error)) return peerWins("unmergeableVersions");
        throw error;
    }

    const peerWon = new Set<string>();
    const handMerged = new Set<string>();
    for (let round = 0; round < MAX_POLICY_ROUNDS && !decisions.canBuild; round++) {
        for (const conflict of decisions.openConflicts) {
            if (!isStillOpen(decisions, conflict.id)) continue;
            if (conflict.state === "bothChanged") {
                const merged = await mergedPerProperty(sources, decisions, conflict.id);
                if (merged) {
                    if (merged.keepsPage) handMerged.add(conflict.id);
                    if (merged.peerWonAProperty) peerWon.add(conflict.id);
                    continue;
                }
            }
            if (!pickPeerFirst(decisions, conflict.id)) return peerWins("undecidable");
            peerWon.add(conflict.id);
        }
    }
    if (!decisions.canBuild) return peerWins("undecidable");
    const resolution = decisions.resolution();
    if (!keepsPageChanges(decisions.result.elements, resolution, handMerged)) {
        return peerWins("nothingOfPageKept");
    }
    const layoutClashes = layoutClashesOf(
        decisions.result.elements,
        resolution,
        (id) => sources.snapshots.current.get(id)?.layout === sources.snapshots.incoming.get(id)?.layout,
    );
    layoutClashes.peerWon.forEach((id) => peerWon.add(id));
    let xml: string;
    try {
        ({ xml } = await buildMerged(sources, decisions));
    } catch {
        return peerWins("buildRefused");
    }
    // The line merge refused a clash, so the peer's text back means the page lost it.
    if (xml === versions.current) return peerWins("nothingOfPageKept");
    return {
        kind: "merged",
        text: xml,
        peerWon: [...peerWon],
        handMerged: [...handMerged],
        ...(layoutClashes.pageWon.length > 0 ? { pageWonLayout: layoutClashes.pageWon } : {}),
    };
}

function isStillOpen(decisions: MergeDecisions, id: string): boolean {
    return decisions.openConflicts.some((conflict) => conflict.id === id);
}

function pickPeerFirst(decisions: MergeDecisions, id: string): boolean {
    return (
        decisions.pickWithRemoved(id, "current").applied ||
        decisions.pickWithRemoved(id, "incoming").applied
    );
}

async function mergedPerProperty(
    sources: MergeSources,
    decisions: MergeDecisions,
    id: string,
): Promise<{ readonly peerWonAProperty: boolean; readonly keepsPage: boolean } | undefined> {
    const element = decisions.result.elements.find((candidate) => candidate.id === id);
    const texts = sources.handMergeTexts.get(id);
    if (!element || !texts) return undefined;
    const side = structureSideOf(element);
    const merged = mergeElementTexts(texts);
    if (!side || !merged) return undefined;
    if (!decisions.pick(id, side).applied) return undefined;
    try {
        const canonical = await cutElementText(
            sources.snapshotModdle,
            merged.text,
            element.type,
            keepsInText(handMergeScopeOf(element.type)),
        );
        const outcome = await acceptHandMerge(sources, decisions, id, side, canonical);
        if (outcome.applied) {
            // The peer's own text back means the peer won every property the page changed.
            const keepsPage = side === "incoming" || decisions.handMergeOf(id) !== undefined;
            return { peerWonAProperty: merged.peerWon.length > 0, keepsPage };
        }
    } catch {
        // A merged text moddle cannot read is no hand merge: the peer wins below.
    }
    decisions.unpick(id);
    return undefined;
}
