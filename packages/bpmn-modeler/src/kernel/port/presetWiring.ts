/**
 * What composition hands the viewer facade, which may not import the modules
 * itself: the kernel's default modules.
 * Goes in #2802 S4, when the viewer builds on `createSurface`.
 */
export interface PresetWiring {
    readonly defaultModules: readonly unknown[];
}
