// In-repo clients only, like `unpublished.ts`: a tsconfig path, no package.json export and no
// lib-build entry. `/kernel` ships without plugin loading, held back on #2217 so its API stays
// free to change. Kept apart from `unpublished.ts`, which Orca imports statically, so the loader
// stays out of every bundle that does not load add-ons.
export type { SurfacePluginOptions } from "./composition/presets/surfacePluginOptions";
export { loadPluginFeatures } from "./plugins/service/loadPlugins";
export type { LoadedPluginFeatures } from "./plugins/service/loadPlugins";
export { openWithPluginsOrWithout } from "./plugins/service/openWithPlugins";
export type {
    PluginAttempt,
    PluginOpened,
    PluginOpening,
    PluginOpeningReport,
    PluginReportSinks,
} from "./plugins/service/openWithPlugins";
