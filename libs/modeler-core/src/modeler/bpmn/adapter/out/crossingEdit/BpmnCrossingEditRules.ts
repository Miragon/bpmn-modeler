import { type CrossingEditSides, mixedBpmnProperties } from "@miragon/bpmn-modeler-shared";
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
 * documentation and each flow's bend points as one side wrote them, and parse
 * with the engine's moddle without a warning neither side had. The sides are
 * parsed only when the merged text is not clean.
 */
export class BpmnCrossingEditRules implements CrossingEditDocumentRules {
    constructor(private readonly parser: BpmnTextParserPort) {}

    async admitMerged(
        merged: string,
        sides: CrossingEditSides,
    ): Promise<MergedTextVerdict> {
        const { ours, theirs } = sides;
        if (!mergeKeepsEngine(merged, theirs)) return "invalidMerge";
        if (mixedBpmnProperties(merged, sides).length > 0) return "sameProperty";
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
        return bpmnElementsEditedBetween(base, edited);
    }
}
