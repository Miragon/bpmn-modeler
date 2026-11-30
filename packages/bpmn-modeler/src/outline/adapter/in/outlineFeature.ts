import OutlineModule from "bpmn-js/lib/features/outline";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";

/** @experimental Selection and hover outlines, which `NavigatedViewer` leaves out and `Modeler` brings. */
export function outline(): BpmnFeature {
    return { id: "outline", modules: [OutlineModule] };
}
