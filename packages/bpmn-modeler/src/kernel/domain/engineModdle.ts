import {
    detectEngine,
    type Engine,
    ENGINE_LABEL,
    ENGINE_NAMESPACE,
} from "@miragon/bpmn-modeler-types/domain";

// The engine features' factory names, which a client lists to add an engine's package.
const ENGINE_FEATURE: Record<Engine, string> = { c7: "camunda7()", c8: "camunda8()" };

/**
 * The engine `xml` targets when the surface's moddle has no package for it, so the
 * surface cannot read the model's engine properties; `undefined` for an untagged or
 * unreadable model, or one whose engine package is registered.
 */
export function missingEngineModdle(
    xml: string,
    registeredUris: readonly string[],
): Engine | undefined {
    const engine = detectEngine(xml);
    return engine && !registeredUris.includes(ENGINE_NAMESPACE[engine].uri) ? engine : undefined;
}

export function missingEngineModdleWarning(engine: Engine): string {
    const { prefix, uri } = ENGINE_NAMESPACE[engine];
    return (
        `this model targets ${ENGINE_LABEL[engine]}, but the surface has no "${prefix}" moddle package ` +
        `(${uri}), so it cannot read or edit the model's engine properties; add the ` +
        `${ENGINE_FEATURE[engine]} feature`
    );
}
