import {
    type CrossingEditSides,
    elementsMisplacedByMerge,
    flowsDetachedByMerge,
    type MergedCrossingEdit,
    mixedBpmnProperties,
} from "@miragon/bpmn-modeler-shared";
import { detectEngineWithNamespaceFallback } from "@miragon/bpmn-modeler-types/domain";

import { EditedElement } from "../../../../../editorSession/domain/documentWrite";
import {
    CrossingEditDocumentRules,
    MergedTextVerdict,
} from "../../../../../editorSession/port/CrossingEditDocumentRules";
import { bpmnElementsEditedBetween } from "../../../domain/editedBpmnElements";
import {
    mergedBpmnVerdict,
    mergeKeepsEngine,
    parsedCleanly,
    verdictWithoutOurs,
} from "../../../domain/mergedBpmnAdmission";
import { BpmnTextParserPort } from "../../../port/bpmnPorts";

/**
 * A merged BPMN text must keep the diagram's engine, hold each element's
 * documentation and each flow's bend points as one side wrote them, leave no
 * flow detached from the shapes both sides drew it on, hold no route the
 * merge could not derive (`routesNotDerived`), parse with the engine's moddle
 * without a warning neither side had, and hold each part of an element (its
 * node, each DI node) one side changed as that side made it. The bend points
 * of a route the merge derived or could not derive are left to it. The list
 * check comes before the flow check: a
 * route both sides changed may also be detached, and `sameProperty` names its
 * cause. The document is parsed only when the merged text is not clean, the
 * page's text only when the document does not cover its warnings, and the
 * elements are read only in a text that parses.
 */
export class BpmnCrossingEditRules implements CrossingEditDocumentRules {
    constructor(private readonly parser: BpmnTextParserPort) {}

    async admitMerged(
        merge: MergedCrossingEdit,
        sides: CrossingEditSides,
    ): Promise<MergedTextVerdict> {
        const verdict = await this.parsedVerdict(merge, sides);
        if (verdict !== "admitted") return verdict;
        return elementsMisplacedByMerge(merge.text, sides).length > 0 ? "invalidMerge" : "admitted";
    }

    private async parsedVerdict(
        { text: merged, routesNotDerived, routesDerived }: MergedCrossingEdit,
        sides: CrossingEditSides,
    ): Promise<MergedTextVerdict> {
        const { ours, theirs } = sides;
        if (!mergeKeepsEngine(merged, theirs)) return "invalidMerge";
        const routesOfTheMerge = [...routesDerived, ...routesNotDerived];
        if (mixedBpmnProperties(merged, sides, routesOfTheMerge).length > 0) return "sameProperty";
        if (flowsDetachedByMerge(merged, sides).length > 0) return "invalidMerge";
        if (routesNotDerived.length > 0) return "invalidMerge";
        const engine = detectEngineWithNamespaceFallback(theirs);
        const mergedParse = await this.parser.parse(merged, engine);
        if (parsedCleanly(mergedParse)) return "admitted";
        const parses = { merged: mergedParse, theirs: await this.parser.parse(theirs, engine) };
        return (
            verdictWithoutOurs(parses) ??
            mergedBpmnVerdict({ ...parses, ours: await this.parser.parse(ours, engine) })
        );
    }

    elementsEditedBetween(base: string, edited: string): EditedElement[] {
        return bpmnElementsEditedBetween(base, edited);
    }
}
