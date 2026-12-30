import {
    baseUnderOwnEdits,
    type CrossingEditSides,
    editInParts,
    mergeCrossingEdit,
} from "@miragon/bpmn-modeler-shared";
import { mergeCrossingEditDerivingRoutes } from "@miragon/bpmn-modeler-shared/crossingEdit";

import { CrossingMergeCost } from "../domain/crossingMergeLog";
import {
    EditedElement,
    MergeRefusal,
    PartialMerge,
    sameDocumentText,
} from "../domain/documentWrite";
import { CrossingEditPorts } from "../port/CrossingEditDocumentRules";

interface Refused {
    readonly kind: "refused";
    readonly refusal: MergeRefusal;
    /** The elements lost; every element the edit changed where unset. */
    readonly editedElements?: readonly EditedElement[];
}

/** A merged text the gate admitted, the document already holding the edit, or why there is none. */
type AdmittedMerge =
    | { readonly kind: "merged"; readonly text: string; readonly without?: PartialMerge }
    | { readonly kind: "alreadyMerged" }
    | Refused;

/** The merges tried for one crossing edit, whole and in parts, and what they cost; one instance per edit. */
export class CrossingMergeTrials {
    private ms = 0;
    private attempts = 0;
    private unitsTried = 0;
    private gateRuns = 0;
    private characters = 0;

    constructor(private readonly ports: Pick<CrossingEditPorts, "rules" | "routes">) {}

    get cost(): CrossingMergeCost {
        const { ms, attempts, unitsTried, gateRuns, characters } = this;
        return { ms, attempts, unitsTried, gateRuns, characters };
    }

    /** @param own The document as the page's own merged edits left it, where they were the first change. */
    async admittedMerge(sides: CrossingEditSides, own: string | undefined): Promise<AdmittedMerge> {
        this.attempts++;
        this.characters = sides.theirs.length;
        const startedAt = performance.now();
        try {
            return await this.admittedWholeOrInPart(sides, own);
        } finally {
            this.ms += performance.now() - startedAt;
        }
    }

    private async admittedWholeOrInPart(
        sides: CrossingEditSides,
        own: string | undefined,
    ): Promise<AdmittedMerge> {
        const merge = await this.admittedWhole(sides, own);
        if (merge.kind !== "refused") return merge;
        return (await this.admittedInPart(sides, own, merge.refusal)) ?? merge;
    }

    /** The merge of the edit without its units that do not merge alone; `undefined` where that saves nothing. */
    private async admittedInPart(
        sides: CrossingEditSides,
        own: string | undefined,
        whole: MergeRefusal,
    ): Promise<AdmittedMerge | undefined> {
        const trials = editInParts(sides, whole);
        let merge: AdmittedMerge | undefined;
        let step = trials.next();
        while (!step.done) {
            const { sides: tried, gated, part } = step.value;
            // Each unit is tried by its text first, so its trial through the gate is no second unit.
            if (part === "unit" && !gated) this.unitsTried++;
            merge = await this.admittedWhole(tried, own, gated);
            step = trials.next(merge.kind === "refused" ? merge.refusal : undefined);
        }
        if (!step.value || !merge) return undefined;
        const { base, dropped, refusal } = step.value;
        const editedElements = this.ports.rules.elementsEditedBetween(base, dropped);
        return merge.kind === "merged"
            ? { ...merge, without: { partRefused: refusal, editedElements } }
            : { kind: "refused", refusal, editedElements };
    }

    private async admittedWhole(
        sides: CrossingEditSides,
        own: string | undefined,
        gated = true,
    ): Promise<AdmittedMerge> {
        const merge = gated ? await this.admitted(sides) : this.merged(sides);
        if (merge.kind !== "refused" || own === undefined) return merge;
        const overOwn = await this.mergedOverOwnEdits(sides, own);
        return overOwn.kind === "refused" ? merge : overOwn;
    }

    private async mergedOverOwnEdits(
        { base, ours, theirs }: CrossingEditSides,
        own: string,
    ): Promise<AdmittedMerge> {
        const underOwn = baseUnderOwnEdits({ base, ours, own });
        if (underOwn === undefined) return { kind: "refused", refusal: "lineBound" };
        // Only baseUnderOwnEdits keeps an own change from being dropped: a dropped value is the edit's
        // own base value, which the gate takes for one side's. The gate judges what the merge holds.
        const onOwn = await this.admitted(
            { base: underOwn, ours, theirs: own },
            { base, ours, theirs: own },
        );
        if (onOwn.kind !== "merged" || sameDocumentText(theirs, own)) return onOwn;
        return this.admitted({ base: own, ours: onOwn.text, theirs });
    }

    private async admitted(
        sides: CrossingEditSides,
        judged: CrossingEditSides = sides,
    ): Promise<AdmittedMerge> {
        const merge = this.merged(sides);
        if (merge.kind !== "merged") return merge;
        this.gateRuns++;
        const verdict = await this.ports.rules.admitMerged(merge, judged);
        if (verdict !== "admitted") return { kind: "refused", refusal: verdict };
        return { kind: "merged", text: merge.text };
    }

    private merged(sides: CrossingEditSides) {
        const { routes } = this.ports;
        const merge = routes
            ? mergeCrossingEditDerivingRoutes(sides, routes)
            : mergeCrossingEdit(sides);
        if (merge.kind === "merged" || merge.kind === "alreadyMerged") return merge;
        return { kind: "refused", refusal: merge.kind } as const;
    }
}
