import { DIAGRAM_PATCHED } from "@miragon/bpmn-modeler-types/domain";

interface PatchEventBus {
    on(event: typeof DIAGRAM_PATCHED, listener: () => void): void;
    fire(event: "variables.changed"): void;
}

/**
 * Drops the variables `@bpmn-io/variable-resolver` cached, after a patched
 * peer change: it renews them on `commandStack.changed`, `import.done` and
 * `diagram.clear`, none of which a patch fires, and on its own
 * `variables.changed`, which nothing else in the bundle listens to.
 */
export class VariableResolverPatch {
    static $inject = ["eventBus"];

    constructor(eventBus: PatchEventBus) {
        eventBus.on(DIAGRAM_PATCHED, () => eventBus.fire("variables.changed"));
    }
}

export const VariableResolverPatchModule = {
    __init__: ["variableResolverPatch"],
    variableResolverPatch: ["type", VariableResolverPatch],
};
