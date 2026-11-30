import type { ModuleDeclaration } from "didi";

export interface DidiInjector {
    /** didi's provider table: `[factory, function or value, kind]` per DI name. */
    readonly _providers: Readonly<Record<string, readonly unknown[]>>;
    readonly constructor: new (modules: ModuleDeclaration[]) => { init(): void };
}

/** didi keeps its provider table private and ships no accessor for it. */
export function providerTableOf(injector: DidiInjector): DidiInjector["_providers"] {
    const stored: unknown = injector._providers;
    if (typeof stored !== "object" || stored === null) {
        throw new Error("didi no longer exposes _providers");
    }
    return injector._providers;
}
