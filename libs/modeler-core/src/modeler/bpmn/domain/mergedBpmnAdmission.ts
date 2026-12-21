import type { CrossingEditVerdict } from "@miragon/bpmn-modeler-shared";
import { detectEngineWithNamespaceFallback } from "@miragon/bpmn-modeler-types/domain";

/** What a BPMN parser made of a text: rejected, or parsed with its warnings' messages. */
export type BpmnTextParse =
    | { readonly kind: "rejected" }
    | { readonly kind: "parsed"; readonly warnings: readonly string[] };

export interface MergedBpmnParses {
    readonly merged: BpmnTextParse;
    readonly theirs: BpmnTextParse;
    readonly ours: BpmnTextParse;
}

/** An engine change is not an edit an instance takes, so a merge that makes one is refused. */
export function mergeKeepsEngine(merged: string, theirs: string): boolean {
    return detectEngineWithNamespaceFallback(merged) === detectEngineWithNamespaceFallback(theirs);
}

export function parsedCleanly(parse: BpmnTextParse): boolean {
    return parse.kind === "parsed" && parse.warnings.length === 0;
}

// moddle-xml appends where it met the content, which an inserted line above moves.
function withoutPosition(warning: string): string {
    return warning.replace(/\n\s*line: \d+\n\s*column: \d+/g, "");
}

function counted(warnings: readonly string[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const warning of warnings.map(withoutPosition)) {
        counts.set(warning, (counts.get(warning) ?? 0) + 1);
    }
    return counts;
}

function warningsOf(parse: BpmnTextParse): readonly string[] {
    return parse.kind === "parsed" ? parse.warnings : [];
}

/**
 * Whether the editor may write a merged BPMN text. bpmn-moddle parses laxly:
 * a dangling reference or a duplicate id only warns, and bpmn-js then leaves
 * the element out, so a merged text may carry no warning that neither side had.
 */
export function mergedBpmnVerdict({ merged, theirs, ours }: MergedBpmnParses): CrossingEditVerdict {
    if (theirs.kind === "rejected") return "unreadableDocument";
    if (merged.kind === "rejected") return "invalidMerge";
    const theirsCounts = counted(theirs.warnings);
    const oursCounts = counted(warningsOf(ours));
    for (const [warning, count] of counted(merged.warnings)) {
        const allowed = Math.max(theirsCounts.get(warning) ?? 0, oursCounts.get(warning) ?? 0);
        if (count > allowed) return "invalidMerge";
    }
    return "admitted";
}

/**
 * The verdict of `mergedBpmnVerdict` where the page's text cannot change it,
 * else `undefined`: only a warning the document does not cover asks for the
 * page's.
 */
export function verdictWithoutOurs(
    parses: Omit<MergedBpmnParses, "ours">,
): CrossingEditVerdict | undefined {
    const verdict = mergedBpmnVerdict({ ...parses, ours: { kind: "parsed", warnings: [] } });
    const uncoveredWarning = verdict === "invalidMerge" && parses.merged.kind === "parsed";
    return uncoveredWarning ? undefined : verdict;
}
