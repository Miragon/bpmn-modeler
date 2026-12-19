import type { BpmnFeature } from "../kernel/domain/bpmnFeature";
import { moddlePrefixOf } from "../kernel/domain/featureMerge";
import { BPMN_JS_MODDLE_PACKAGES } from "../kernel/domain/moddlePackages";

// bpmn-js lists its own packages under their prefixes, so a caller's package under one of
// these keys replaces it, and one under any other key with such a prefix makes a pair.
const BASE_MODDLE_PREFIXES = BPMN_JS_MODDLE_PACKAGES.map(({ prefix }) => prefix);

/**
 * The prefix two different keys carry once the features' moddle extensions merge
 * by key onto bpmn-js's own packages, as its `moddleExtensions` option merges;
 * moddle rejects such a pair, where the kernel's merge would keep the later
 * package. Every preset keeps that rejection; a plugin's moddle prefix follows
 * the kernel's rules instead.
 */
export function moddlePrefixUnderTwoKeys(features: readonly BpmnFeature[]): string | undefined {
    const byKey: Record<string, object> = Object.assign(
        Object.fromEntries(BASE_MODDLE_PREFIXES.map((prefix) => [prefix, { prefix }])),
        ...features.map((feature) => feature.moddleExtensions ?? {}),
    );
    const seen = new Set<string>();
    for (const [key, extension] of Object.entries(byKey)) {
        const prefix = moddlePrefixOf(key, extension);
        if (seen.has(prefix)) {
            return prefix;
        }
        seen.add(prefix);
    }
    return undefined;
}

/** Throws as moddle does for such a pair, before the kernel's merge can keep the later package. */
export function requireOneKeyPerModdlePrefix(features: readonly BpmnFeature[]): void {
    const prefix = moddlePrefixUnderTwoKeys(features);
    if (prefix !== undefined) {
        throw new Error(`package with prefix <${prefix}> already defined`);
    }
}
