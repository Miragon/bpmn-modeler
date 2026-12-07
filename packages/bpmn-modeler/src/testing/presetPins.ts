// Pins of a built preset surface, and what leaving features out of its list removes from them.
import type { Engine } from "@miragon/bpmn-modeler-types";
import { SURFACE_MODE_SERVICE, type SurfaceModeService } from "@miragon/bpmn-modeler-types/domain";

import { copyAsImage } from "../copyAsImage/adapter/in/copyAsImageFeature";
import { elementTemplates } from "../elementTemplates/adapter/in/elementTemplatesFeature";
import type { FeatureEntry } from "../kernel/port/bpmnSurface";
import { templateIcons } from "../templateIcons/adapter/in/templateIconsFeature";
import {
    assembleModules,
    byCodeUnit,
    disagreementsWithInjector,
    winnerText,
    type DidiInjector,
    type DiModule,
} from "./diModuleAssembly";
import { configLeaves, surfacePinsOf, type ModdlePackage, type SurfacePins } from "./presetPinText";

export interface BuiltSurface {
    getService<T = unknown>(name: string): T;
    destroy(): void;
}

interface OptionalLookup {
    get<T>(name: string, strict: false): T | null;
}

/** The pins of a built surface; throws where they disagree with its injector. */
export function pinsOfSurface(
    surface: BuiltSurface,
    roles: ReadonlyMap<object, string>,
): SurfacePins {
    const moddle = surface.getService<{ getPackages(): ModdlePackage[] }>("moddle");
    const injector = surface.getService<DidiInjector & OptionalLookup>("injector");
    const pins = surfacePinsOf(
        surface.getService<{ modules: DiModule[] }>("config"),
        moddle.getPackages(),
        roles,
        injector.get<SurfaceModeService>(SURFACE_MODE_SERVICE, false)?.get(),
    );
    const disagreements = disagreementsWithInjector(pins.assembly, injector);
    if (disagreements.length > 0) {
        throw new Error(`the pins disagree with the injector:\n${disagreements.join("\n")}`);
    }
    return pins;
}

/** What `modelerFeatures` lists beyond the editing segments. */
export function modelerOnlyFeatures(engine: Engine): FeatureEntry[] {
    return [copyAsImage(), templateIcons(), elementTemplates(engine)];
}

/** What `createViewer` and `createDesigner` list beyond their presets' features and capabilities. */
export function viewerAndDesignerOnlyFeatures(): FeatureEntry[] {
    return [templateIcons()];
}

/**
 * The delta `optionDelta(full, kept)` prints when `kept` is `full` without `features`: their
 * modules, DI names, `__init__` entries and config leaves that `kept` lacks, each as a removal.
 */
export async function removalDelta(
    features: readonly FeatureEntry[],
    kept: SurfacePins,
): Promise<string[]> {
    const resolved = await Promise.all(features);
    const removed = assembleModules(resolved.flatMap(({ modules }) => modules as DiModule[]));
    const keptModules = new Set(kept.assembly.modules.map(({ text }) => text));
    const keptInits = new Set(kept.assembly.inits.map(({ text }) => text));
    const config = new Map(resolved.flatMap(({ config = {} }) => [...configLeaves(config)]));
    return [
        ...section(
            "modules",
            removed.modules.filter(({ text }) => !keptModules.has(text)).map(({ text }) => text),
        ),
        ...section(
            "providers",
            [...removed.registrations]
                .filter(([name]) => !kept.assembly.registrations.has(name))
                .sort(([left], [right]) => byCodeUnit(left, right))
                .map(([name, list]) => `${name}: ${winnerText(list)}`),
        ),
        ...section(
            "__init__",
            removed.inits.filter(({ text }) => !keptInits.has(text)).map(({ text }) => text),
        ),
        ...section(
            "config",
            [...config]
                .filter(([path]) => !kept.config.has(path))
                .sort(([left], [right]) => byCodeUnit(left, right))
                .map(([path, value]) => `${path}: ${value}`),
        ),
    ];
}

function section(heading: string, removals: readonly string[]): string[] {
    return removals.length === 0 ? [] : [`${heading}:`, ...removals.map((line) => `- ${line}`)];
}
