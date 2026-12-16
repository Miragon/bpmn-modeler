import {
    type CrossingEditSides,
    elementsMisplacedByMerge,
    type LineAlignment,
    flowsDetachedByMerge,
    mixedBpmnProperties,
} from "@miragon/bpmn-modeler-shared";
import { detectEngineWithNamespaceFallback } from "@miragon/bpmn-modeler-types/domain";

import { EditedElement } from "../../../../../editorSession/domain/documentWrite";
import {
    CrossingEditDocumentRules,
    MergedTextVerdict,
} from "../../../../../editorSession/port/CrossingEditDocumentRules";
import { bpmnElementsEditedBetween } from "../../../domain/editedBpmnElements";
import { mergedBpmnVerdict, mergeKeepsEngine, parsedCleanly } from "../../../domain/mergedBpmnAdmission";
import { BpmnTextParserPort } from "../../../port/bpmnPorts";

/**
 * A merged BPMN text must keep the diagram's engine, hold each element's
 * documentation and each flow's bend points as one side wrote them, leave no
 * flow detached from the shapes both sides drew it on, parse with the
 * engine's moddle without a warning neither side had, and hold each element
 * one side changed as that side made it. The list check comes before the
 * flow check: a route both sides changed may also be detached, and
 * `sameProperty` names its cause. The sides are parsed only when the merged
 * text is not clean, and the elements are read only in a text that parses.
 */
export class BpmnCrossingEditRules implements CrossingEditDocumentRules {
    readonly mergeAlignment: LineAlignment;
    private readonly gateAlignment: LineAlignment;

    /** Spike #3037 E1: `alignment` sets how the merge and the gate's element reading align the texts. */
    constructor(
        private readonly parser: BpmnTextParserPort,
        alignment: { readonly merge?: LineAlignment; readonly gate?: LineAlignment } = {},
    ) {
        this.mergeAlignment = alignment.merge ?? "myers";
        this.gateAlignment = alignment.gate ?? "myers";
    }

    async admitMerged(
        merged: string,
        sides: CrossingEditSides,
    ): Promise<MergedTextVerdict> {
        const verdict = await this.parsedVerdict(merged, sides);
        if (verdict !== "admitted") return verdict;
        return elementsMisplacedByMerge(merged, sides, this.gateAlignment).length > 0
            ? "invalidMerge"
            : "admitted";
    }

    private async parsedVerdict(
        merged: string,
        sides: CrossingEditSides,
    ): Promise<MergedTextVerdict> {
        const { ours, theirs } = sides;
        if (!mergeKeepsEngine(merged, theirs)) return "invalidMerge";
        if (mixedBpmnProperties(merged, sides).length > 0) return "sameProperty";
        if (flowsDetachedByMerge(merged, sides).length > 0) return "invalidMerge";
        const engine = detectEngineWithNamespaceFallback(theirs);
        const mergedParse = await this.parser.parse(merged, engine);
        if (parsedCleanly(mergedParse)) return "admitted";
        const [theirsParse, oursParse] = await Promise.all([
            this.parser.parse(theirs, engine),
            this.parser.parse(ours, engine),
        ]);
        return mergedBpmnVerdict({ merged: mergedParse, theirs: theirsParse, ours: oursParse });
    }

    elementsEditedBetween(base: string, edited: string): EditedElement[] {
        return bpmnElementsEditedBetween(base, edited, this.gateAlignment);
    }
}
