/** A surface's DI injector, such as `surface.getService("injector")`. */
export interface AppendMenuInjector {
    get<T>(name: string, strict: false): T | null;
}

/** The `appendMenuOverride` service's favourites slice. */
export interface AppendMenuFavourites {
    setFavourites(types: string[]): void;
}

function appendMenuOverrideOf(injector: AppendMenuInjector): AppendMenuFavourites | null {
    return injector.get<AppendMenuFavourites>("appendMenuOverride", false);
}

export function hasAppendMenu(injector: AppendMenuInjector): boolean {
    return appendMenuOverrideOf(injector) !== null;
}

/** A surface built without the append menu ignores favourites. */
export function applyFavouriteBpmnElements(
    injector: AppendMenuInjector,
    types: readonly string[],
): void {
    appendMenuOverrideOf(injector)?.setFavourites([...types]);
}
