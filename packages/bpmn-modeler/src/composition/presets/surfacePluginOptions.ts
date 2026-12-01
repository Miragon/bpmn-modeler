import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";

/**
 * What the modeler and designer presets read beyond their published options:
 * add-ons as kernel descriptors, merged after every feature, and the designer's
 * warning sink for what the merge drops. In-repo only until `/kernel` ships
 * (#2217), because no entry's declarations may name the kernel's types; a
 * caller passes a variable of the intersected type.
 */
export interface SurfacePluginOptions {
    readonly plugins?: readonly BpmnFeature[];
    onWarning?(message: string): void;
}
