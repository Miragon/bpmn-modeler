import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";

/** The presets' two escape hatches, typed as bpmn-js types its options of the same names. */
export interface CallerOptions {
    readonly additionalModules?: unknown[];
    readonly moddleExtensions?: Record<string, object>;
}

/** The caller's own modules and moddle packages; a preset lists it last, so they win. */
export function callerFeature({ additionalModules, moddleExtensions }: CallerOptions): BpmnFeature {
    return {
        id: "caller",
        modules: additionalModules ?? [],
        ...(moddleExtensions !== undefined && { moddleExtensions }),
    };
}
