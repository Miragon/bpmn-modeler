import type { FactWrite } from "./crossingOps";

export interface CarriedLocal {
    /** The first of the document's texts the edit could reach. */
    readonly historyFrom: number;
    readonly effect: {
        readonly edit: { readonly kind: string; readonly target: string };
        readonly writes: readonly FactWrite[];
    };
}

export type CarriedEdits<T> =
    | {
          readonly edits: readonly T[];
          /**
           * The flows a carried edit bent whose end the peer moved: bpmn-js
           * shows their labels as the merge should only where the play makes
           * the bend first, on the base, and the peer's move after it.
           */
          readonly bentBeforeMove: readonly string[];
      }
    | { readonly notJudged: string };

/**
 * The local edits a merged write carried: those made after the page's base
 * reached the document, taken or merged, and before the write did, that touch an element the
 * page's text changes. Chosen by when they were made, not by their end state,
 * so a later edit of the same element does not hide an earlier one.
 */
export function carriedLocalEdits<T extends CarriedLocal>({
    history,
    writeIndex,
    base,
    ourChanged,
    theirMoved,
    flowEnds,
    locals,
}: {
    /** The document's texts; a merged write's `sides.ours` is the page's text the host merged. */
    readonly history: ReadonlyArray<{
        readonly text: string;
        readonly sides?: { readonly ours: string };
    }>;
    readonly writeIndex: number;
    readonly base: string;
    /** Ids whose facts differ between the base and the page's text. */
    readonly ourChanged: ReadonlySet<string>;
    /** Ids whose bounds differ between the base and the peer's text. */
    readonly theirMoved: ReadonlySet<string>;
    readonly flowEnds: ReadonlyMap<string, { readonly source: string; readonly target: string }>;
    readonly locals: readonly T[];
}): CarriedEdits<T> {
    const baseIndex = history
        .slice(0, writeIndex)
        .findLastIndex((version) => version.text === base || version.sides?.ours === base);
    if (baseIndex < 0) return { notJudged: "baseNotInHistory" };
    const edits = locals.filter(
        ({ historyFrom, effect }) =>
            historyFrom > baseIndex &&
            historyFrom <= writeIndex &&
            effect.writes.some((write) => ourChanged.has(write.id)),
    );
    const bent = edits
        .filter(({ effect }) => effect.edit.kind === "waypoint")
        .map(({ effect }) => effect.edit.target);
    const bentBeforeMove = [...new Set(bent)].filter((id) => {
        const ends = flowEnds.get(id);
        return ends !== undefined && (theirMoved.has(ends.source) || theirMoved.has(ends.target));
    });
    return { edits, bentBeforeMove };
}
