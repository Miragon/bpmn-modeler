import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";

/**
 * What the modeler and designer presets read beyond their published options:
 * add-ons as kernel descriptors, merged after every feature, and the designer's
 * warning sink for what the merge drops. In-repo only, held back from the
 * published presets so its API stays free to change; a caller passes a
 * variable of the intersected type.
 */
export interface SurfacePluginOptions {
    readonly plugins?: readonly BpmnFeature[];
    onWarning?(message: string): void;
}
