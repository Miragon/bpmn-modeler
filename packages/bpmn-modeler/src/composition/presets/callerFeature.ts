import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";

/** The presets' two escape hatches, typed as bpmn-js types its options of the same names. */
export interface CallerOptions {
    readonly additionalModules?: unknown[];
    readonly moddleExtensions?: Record<string, object>;
}

// bpmn-js tolerates a key set to nothing, such as a package a JavaScript caller switched off.
function packagesOf(moddleExtensions: Record<string, object>): Record<string, object> {
    return Object.fromEntries(
        Object.entries(moddleExtensions).filter(([, extension]) => extension != null),
    );
}

/** The caller's own modules and moddle packages; a preset lists it last, so they win. */
export function callerFeature({ additionalModules, moddleExtensions }: CallerOptions): BpmnFeature {
    return {
        id: "caller",
        modules: additionalModules ?? [],
        ...(moddleExtensions != null && { moddleExtensions: packagesOf(moddleExtensions) }),
    };
}
