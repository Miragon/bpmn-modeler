import {
    type Engine,
    pluginConstructionFailureReport,
    pluginLoaderFailureReport,
    type PluginLoadReport,
    pluginLoadReport,
    pluginsUnansweredReport,
} from "@miragon/bpmn-modeler-types";
import type { PluginOpening } from "@miragon/bpmn-modeler/unpublished-plugins";
import { type BpmnPluginAsset, LogWarningCommand, ShowInfoCommand } from "@miragon/bpmn-modeler-shared";

import type { HostChannel } from "../../port/hostChannel";

/** The loaded plugins a surface factory opens its model's surface with. */
export interface SurfacePlugins {
    /**
     * Builds through `opening` with the plugins for `engine`, and without them
     * when they break the construction or the diagram `opening.open` opens.
     * `onWarning` takes the kept surface's warnings.
     */
    open<Surface extends { destroy(): void }>(
        engine: Engine | undefined,
        opening: PluginOpening<Surface>,
        onWarning: (message: string) => void,
    ): Promise<Surface>;
}

// Not imported from the loader's alias: a value import would pull its lazy chunk into the main bundle.
export const NO_PLUGINS: SurfacePlugins = {
    open: (_engine, opening, onWarning) => opening.build({ plugins: [], onWarning }),
};

/**
 * Loads the loader only when there is a plugin, so a plain session never
 * fetches its chunk. Never rejects: the editor may start in View, where no
 * surface awaits the plugins yet, so a failure settles to no plugins.
 */
export async function loadSurfacePlugins(
    assets: readonly BpmnPluginAsset[],
    host: HostChannel,
): Promise<SurfacePlugins> {
    if (assets.length === 0) {
        return NO_PLUGINS;
    }
    try {
        const { loadPluginFeatures, openWithPluginsOrWithout } = await import(
            "@miragon/bpmn-modeler/unpublished-plugins"
        );
        const loaded = await loadPluginFeatures(assets);
        reportToHost(host, pluginLoadReport(loaded));
        // An engine whose plugins opened a diagram is not probed again: each probe costs an import.
        const openedWith = new Set<Engine | undefined>();
        return {
            open: async (engine, opening, onWarning) => {
                const opened = await openWithPluginsOrWithout(
                    loaded,
                    engine,
                    openedWith.has(engine) ? { build: (attempt) => opening.build(attempt) } : opening,
                    {
                        onWarning,
                        onFallback: (error) =>
                            reportToHost(host, pluginConstructionFailureReport(error)),
                    },
                );
                if (opened.openedWithPlugins) {
                    openedWith.add(engine);
                }
                return opened.surface;
            },
        };
    } catch (error) {
        reportToHost(host, pluginLoaderFailureReport(error));
        return NO_PLUGINS;
    }
}

export function pluginsWithoutHostAnswer(host: HostChannel): SurfacePlugins {
    reportToHost(host, pluginsUnansweredReport());
    return NO_PLUGINS;
}

function reportToHost(host: HostChannel, report: PluginLoadReport): void {
    for (const logLine of report.logLines) {
        host.postMessage(new LogWarningCommand(logLine));
    }
    if (report.notice) {
        host.postMessage(new ShowInfoCommand(report.notice));
    }
}
