import type { DroppedPlugin, FailedFeature } from "./featureMerge";

const POSITION_LABEL = /^(feature|plugin) #\d+$/;

function describeFinding(list: "feature" | "plugin", { feature, problem }: DroppedPlugin): string {
    return POSITION_LABEL.test(feature)
        ? `${feature} ${problem}`
        : `${list} "${feature}" ${problem}`;
}

/** Why the surface fails: the built-in that cannot be used and its problem. */
export function failedFeatureMessage(failed: FailedFeature): string {
    return describeFinding("feature", failed);
}

export function droppedPluginWarning(dropped: DroppedPlugin): string {
    return `${describeFinding("plugin", dropped)}; the surface is built without it`;
}
