import { type CrossingEditSides, normalizedSides } from "./crossingEdit";
import { type EditUnit, editUnitsOf } from "./editUnits";

/** The most suspects tried alone, as each costs a merge; past these, one counts as clashing. */
export const MAX_UNITS_TRIED = 8;

// Refusals that lie in what the edit changed, so the edit without that part may merge.
const LIES_IN_THE_EDIT: ReadonlySet<string> = new Set([
    "sameLines",
    "sameProperty",
    "invalidMerge",
]);

/** A part of an edit to merge, by the texts alone or also through the host's gate. */
export interface PartTrial {
    readonly sides: CrossingEditSides;
    readonly gated: boolean;
    /** One unit of the edit alone, or all that is left without the clashing ones. */
    readonly part: "unit" | "rest";
}

/** An edit without the part that clashes. */
export interface EditInParts<Refusal> {
    readonly base: string;
    /** The base with the kept part, whose merge was the last trial. */
    readonly kept: string;
    /** The base with the dropped part. */
    readonly dropped: string;
    /** Why the first of the dropped units was refused. */
    readonly refusal: Refusal;
}

/**
 * Finds the part of an edit refused as `whole` that merges without the units
 * that do not merge alone. The caller merges each trial it yields and answers why that
 * was refused, or `undefined` where it was not. The units are tried by their
 * texts first, as the gate costs more than the merge, and through the gate
 * only where the rest is refused still. It returns `undefined` where no part
 * can be kept: the refusal lies in no part, the edit is one unit, each unit is refused, or the units merge
 * alone and are refused together.
 */
export function* editInParts<Refusal extends string>(
    crossed: CrossingEditSides,
    whole: Refusal,
): Generator<PartTrial, EditInParts<Refusal> | undefined, Refusal | undefined> {
    if (!LIES_IN_THE_EDIT.has(whole)) return undefined;
    const sides = normalizedSides(crossed);
    const edit = editUnitsOf(sides);
    if (!edit) return undefined;
    const clashing = new Set<EditUnit>(edit.suspects.slice(MAX_UNITS_TRIED));
    let refusal: Refusal | undefined;
    for (const gated of [false, true]) {
        const before = clashing.size;
        for (const unit of edit.suspects) {
            if (clashing.has(unit)) continue;
            const ours = edit.textWith([unit]);
            if (ours === undefined) return undefined;
            const refused = yield { sides: { ...sides, ours }, gated, part: "unit" };
            if (refused === undefined) continue;
            clashing.add(unit);
            refusal ??= refused;
        }
        if (clashing.size === edit.units.length) return undefined;
        if (refusal === undefined || clashing.size === before) continue;
        const kept = edit.textWith(edit.units.filter((unit) => !clashing.has(unit)));
        const dropped = edit.textWith([...clashing]);
        if (kept === undefined || dropped === undefined) return undefined;
        const refused = yield { sides: { ...sides, ours: kept }, gated: true, part: "rest" };
        if (refused === undefined) return { base: sides.base, kept, dropped, refusal };
    }
    return undefined;
}
