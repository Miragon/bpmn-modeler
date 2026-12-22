import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import { OutsideChangeMarks } from "../../service/OutsideChangeMarks";
import { RemovedElementGhosts } from "../../service/RemovedElementGhosts";

const OutsideChangeMarksModule = {
    __init__: ["outsideChangeMarks", "removedElementGhosts"],
    outsideChangeMarks: ["type", OutsideChangeMarks],
    removedElementGhosts: ["type", RemovedElementGhosts],
};

/** @experimental Marks what a text given to `reloadDiagram` created or changed until the user selects or edits it. */
export function outsideChangeMarks(): BpmnFeature {
    return { id: "outsideChangeMarks", modules: [OutsideChangeMarksModule] };
}
