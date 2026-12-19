import { droppedPluginWarning, failedFeatureMessage } from "../domain/featureFindings";
import {
    type FailedFeature,
    type FeatureOutcome,
    type KernelVocabulary,
    type MergedFeatures,
    mergeFeatures,
    settleFeatures,
} from "../domain/featureMerge";
import type { SurfaceReporter } from "./reporting";

function featureFailure(failed: FailedFeature): Error {
    return new Error(failedFeatureMessage(failed), { cause: failed.reason });
}

/**
 * Settles and merges the awaited built-ins and plugins.
 *
 * @throws {Error} When a built-in cannot be used; a plugin that cannot be used is warned about and left out.
 */
export function mergeSurfaceFeatures(
    builtIns: readonly FeatureOutcome[],
    plugins: readonly FeatureOutcome[],
    vocabulary: KernelVocabulary,
    reporter: SurfaceReporter,
): MergedFeatures {
    const load = settleFeatures(builtIns, plugins);
    if (load.kind === "failed") {
        throw featureFailure(load);
    }
    const merged = mergeFeatures(load.builtIns, load.plugins, vocabulary);
    if (merged.kind === "failed") {
        throw featureFailure(merged);
    }
    for (const dropped of [...load.droppedPlugins, ...merged.droppedPlugins]) {
        reporter.warn(droppedPluginWarning(dropped));
    }
    return merged;
}
