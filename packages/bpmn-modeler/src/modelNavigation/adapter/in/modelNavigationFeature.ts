import ContextPadModule from "diagram-js/lib/features/context-pad";
import {
    createModelNavigationModule,
    type ModelNavigationPort,
} from "@miragon/bpmn-model-navigation";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";

/** @experimental Opens a referenced model through the host. */
export function modelNavigation(port: ModelNavigationPort): BpmnFeature {
    return { id: "modelNavigation", modules: [createModelNavigationModule(port)] };
}

/**
 * @experimental Model navigation on a readonly surface. bpmn-js's context pad needs
 * modeling, so diagram-js's carries the navigate entry instead.
 */
export function readonlyModelNavigation(port: ModelNavigationPort): BpmnFeature {
    return {
        id: "modelNavigation",
        modules: [ContextPadModule, createModelNavigationModule(port)],
    };
}
