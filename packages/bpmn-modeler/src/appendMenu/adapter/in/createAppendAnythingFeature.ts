import { CreateAppendAnythingModule } from "bpmn-js-create-append-anything";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";

/** @experimental The upstream create and append menus, palette and context-pad entries. */
export function createAppendAnything(): BpmnFeature {
    return { id: "createAppendAnything", modules: [CreateAppendAnythingModule] };
}
