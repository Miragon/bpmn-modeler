import { type Expectation, type FactWrite, holds, type OpEffect } from "./crossingOps";
import type { DroppedWebviewWrite, HostNotice } from "./emulatedExtensionHost";
import {
    deletesAppended,
    type FactsOf,
    type HeldText,
    holdingIn,
    type LandedOp,
    landingOf,
    parsedFacts,
} from "./landingOrder";
import { type ChangedFact, changedFacts, elementFacts } from "./modelFacts";
import type { ModelGraph } from "./modelGraph";

/**
 * Where each edit of a crossing run ended up, read from the final text by
 * the facts the edit must leave, not by lines: a change in another element
 * than the one it was made in reads as a phantom.
 */

/** `derived` is kept, but where a merged write re-laid its bend as bpmn-js lays it after both edits. */
type OpVerdict = "kept" | "derived" | "superseded" | "lost" | "partial";

interface JudgedOp {
    readonly effect: OpEffect;
    readonly verdict: OpVerdict;
    readonly failed: readonly Expectation[];
}

export interface PlacementVerdict {
    readonly ops: readonly JudgedOp[];
    /** Facts the final text changed against the opened one that no edit may change. */
    readonly phantom: readonly ChangedFact[];
}

/**
 * Judges `landed`, the edits in the order they reached the document, by
 * `final`. An edit whose facts the final text lacks is superseded where one
 * of `history`'s texts since the edit held them all and a later edit that
 * landed itself, kept or superseded, may have overwritten each; lost where
 * none held them, partial where the final text holds some.
 *
 * `sent` is every text the page sent. An append none of them carries, which
 * the same person's delete took back, is superseded without a text that held
 * it: making the delete proves the page held the task. No other edit made
 * again is excused so: an import may have dropped the first from the page.
 */
export function judgePlacement(
    opened: string,
    final: string,
    landed: readonly LandedOp[],
    history: readonly HeldText[],
    sent: readonly string[],
    factsOf: FactsOf = parsedFacts,
): PlacementVerdict {
    const holding = holdingIn(history, factsOf);
    const judged: JudgedOp[] = [];
    // Last first, so each edit sees whether the later ones landed.
    for (const { effect, historyFrom } of [...landed].reverse()) {
        const holdings = effect.expects.map((expectation) =>
            holding(final, expectation, historyFrom, history.length - 1),
        );
        const failed = effect.expects.filter((_, at) => holdings[at] === undefined);
        const later = judged
            .filter((other) => isKept(other.verdict) || other.verdict === "superseded")
            .flatMap((other) => other.effect.writes);
        const overwritten = failed.every((expectation) =>
            later.some((write) => covers(write, expectation)),
        );
        const everHeld = landingOf({ effect, historyFrom }, history, holding) !== undefined;
        const withdrawn =
            judged.some(
                (other) => isKept(other.verdict) && deletesAppended(other.effect, effect),
            ) &&
            !sent.some((text) =>
                effect.expects.some((expectation) => holds(factsOf(text), expectation)),
            );
        const verdict: OpVerdict =
            failed.length === 0
                ? holdings.includes("relaid")
                    ? "derived"
                    : "kept"
                : overwritten && (everHeld || withdrawn)
                  ? "superseded"
                  : failed.length === effect.expects.length
                    ? "lost"
                    : "partial";
        judged.push({ effect, verdict, failed });
    }
    const ops = judged.reverse();
    const phantom = unexplained(
        changedFacts(factsOf(opened), factsOf(final)),
        landed.map(({ effect }) => effect),
    );
    return { ops, phantom };
}

/** Whether the edit's facts are in the final text, exactly or as bpmn-js re-laid them. */
export function isKept(verdict: OpVerdict): boolean {
    return verdict === "kept" || verdict === "derived";
}

/** The changes none of `effects` may make. */
export function unexplained(
    changes: readonly ChangedFact[],
    effects: readonly OpEffect[],
): ChangedFact[] {
    const writes = effects.flatMap((effect) => effect.writes);
    return changes.filter((changed) => !writes.some((write) => covers(write, changed)));
}

export type Relation = "same" | "adjacent" | "different";

/**
 * `same` where both may change one fact, `adjacent` where they change one
 * element or neighbouring ones in `graph`, `different` otherwise.
 */
export function relationOf(a: OpEffect, b: OpEffect, graph: ModelGraph): Relation {
    // A label bpmn-js laid out again is no fact the person changed.
    const changed = (effect: OpEffect) =>
        effect.writes.filter((write) => write.fact !== "di.label");
    if (
        changed(a).some((write) =>
            changed(b).some((other) => write.id === other.id && overlaps(write, other)),
        )
    ) {
        return "same";
    }
    const near = new Set(changed(a).flatMap((write) => [write.id, ...graph.neighbours(write.id)]));
    return changed(b).some((write) => near.has(write.id)) ? "adjacent" : "different";
}

export type Visibility = "named" | "covered" | "silent";

/**
 * How the user learnt of a lost edit: `named` where a shown notice holds a
 * dropped write that carried it against a base without it, or the page's
 * report of a loss on its element; `covered` where such a write was dropped
 * into an open notice only, which names it in the log alone.
 */
export function visibilityOf(
    effect: OpEffect,
    dropped: readonly DroppedWebviewWrite[],
    notices: readonly HostNotice[],
): Visibility {
    const holdsAll = (text: string) => {
        const facts = elementFacts(text);
        return (
            facts !== undefined && effect.expects.every((expectation) => holds(facts, expectation))
        );
    };
    const carries = (write: DroppedWebviewWrite) =>
        holdsAll(write.content) && !holdsAll(write.base ?? write.hostText);
    const named = notices
        .flatMap((notice) => notice.losses)
        .some((loss) =>
            loss.via === "hostDrop"
                ? carries(loss.write)
                : loss.loss.elementId === effect.edit.target,
        );
    if (named) return "named";
    return dropped.some((write) => write.admission === "coveredByOpenNotice" && carries(write))
        ? "covered"
        : "silent";
}

/** The facts of `canvas` that differ from the document's, as `id fact`. */
export function driftBetween(document: string, canvas: string): string[] {
    return changedFacts(parsedFacts(document), parsedFacts(canvas)).map(
        ({ id, fact }) => `${id} ${fact}`,
    );
}

function covers(
    write: FactWrite,
    changed: { readonly id: string; readonly fact: string },
): boolean {
    return write.id === changed.id && (write.fact === "*" || write.fact === changed.fact);
}

function overlaps(a: FactWrite, b: FactWrite): boolean {
    return a.fact === "*" || b.fact === "*" || a.fact === b.fact;
}
