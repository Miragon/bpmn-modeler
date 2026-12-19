import NativeCopyPasteModule from "bpmn-js-native-copy-paste";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";

/** @experimental Copy and paste between surfaces and pages through the browser clipboard. */
export function nativeCopyPaste(): BpmnFeature {
    return { id: "nativeCopyPaste", modules: [NativeCopyPasteModule] };
}
