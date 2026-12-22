import { appendedTaskId } from "./crossingSchedule";
import { type Expectation, holds, type OpEffect } from "./crossingOps";
import { elementFacts, type ElementFacts } from "./modelFacts";

/** When each edit of a crossing run reached the document, read from the texts it held. */

export type FactsOf = (text: string) => ReadonlyMap<string, ElementFacts>;

/** A text the document held, a merged write's with what it merged. */
export interface HeldText {
    readonly text: string;
    readonly sides?: { readonly ours: string; readonly theirs: string };
    /** The flows whose route the merge derived as one bpmn-js playing both sides lays it, no bend dropped (`judgedHistory`). */
    readonly routesOnPlay?: ReadonlySet<string>;
}

/** An edit and the first of the document's texts it could have reached. */
export interface LandedOp {
    readonly effect: OpEffect;
    readonly historyFrom: number;
}

/** An edit before its landing is known. */
export interface MadeOp extends LandedOp {
    readonly madeAt: number;
}

/** How a text holds an edit's fact: as made, or as the merge that carried the edit re-laid it. */
type Holding = "exact" | "relaid" | undefined;

/**
 * The one reading of whether a text holds an edit's fact, which every verdict
 * uses. A bend is held exactly, or where the text has the route a merged write
 * derived from it as bpmn-js lays it, every bend still in it: a write one of
 * whose sides held the bend, so a route derived from other edits keeps no bend
 * that was lost.
 */
export function holdingIn(history: readonly HeldText[], factsOf: FactsOf) {
    return (text: string, expectation: Expectation, from: number, upTo: number): Holding => {
        const facts = factsOf(text);
        if (holds(facts, expectation)) return "exact";
        const { id, fact } = expectation;
        const route = facts.get(id)?.get(fact);
        if (fact !== "di.waypoints" || route === undefined) return undefined;
        const relaid = history
            .slice(from, upTo + 1)
            .some(
                ({ text: written, sides, routesOnPlay }) =>
                    routesOnPlay?.has(id) &&
                    sides !== undefined &&
                    [sides.ours, sides.theirs].some((side) => holds(factsOf(side), expectation)) &&
                    factsOf(written).get(id)?.get(fact) === route,
            );
        return relaid ? "relaid" : undefined;
    };
}

/** The first of the document's texts since the edit that holds all its facts. */
export function landingOf(
    { effect, historyFrom }: LandedOp,
    history: readonly HeldText[],
    holding: ReturnType<typeof holdingIn>,
): number | undefined {
    for (let at = historyFrom; at < history.length; at++) {
        const { text } = history[at];
        if (effect.expects.every((expectation) => holding(text, expectation, historyFrom, at))) {
            return at;
        }
    }
    return undefined;
}

/**
 * The edits in the order they reached the document: each where the first of
 * the document's texts since it was made holds its facts, an edit that never
 * did after all others. A person's delete of a task they appended is looked
 * for from the text the append landed in: every text before that lacks the
 * task too, whatever became of the delete.
 */
export function inLandingOrder(
    made: readonly MadeOp[],
    history: readonly HeldText[],
    factsOf: FactsOf = parsedFacts,
): LandedOp[] {
    const holding = holdingIn(history, factsOf);
    const landedAt = (op: MadeOp): number => {
        const append = made.find((other) => deletesAppended(op.effect, other.effect));
        const historyFrom = append ? Math.max(op.historyFrom, landedAt(append)) : op.historyFrom;
        return landingOf({ ...op, historyFrom }, history, holding) ?? Number.POSITIVE_INFINITY;
    };
    return made
        .map((op) => ({ op, at: landedAt(op) }))
        .sort((a, b) => a.at - b.at || a.op.madeAt - b.op.madeAt)
        .map(({ op: { effect, historyFrom } }) => ({ effect, historyFrom }));
}

/** Whether `later` is the delete, by the same person, of the task `earlier` appended. */
export function deletesAppended(later: OpEffect, earlier: OpEffect): boolean {
    return (
        later.edit.kind === "remove" &&
        earlier.edit.kind === "append" &&
        later.edit.actor === earlier.edit.actor &&
        later.edit.target === appendedTaskId(earlier.edit.tag)
    );
}

export function parsedFacts(xml: string): ReadonlyMap<string, ElementFacts> {
    const facts = elementFacts(xml);
    if (!facts) throw new Error("A crossing run's text does not parse");
    return facts;
}
