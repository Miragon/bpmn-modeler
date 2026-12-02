import type { CodeLinkMapClient } from "./CodeLinkMapClient";

/** A surface's DI injector, such as `surface.getService("injector")`. */
export interface CodeLinkInjector {
    get<T>(name: string, strict: false): T | null;
}

/** The DI name of the client that holds a surface's implementation status. */
export const CODE_LINK_MAP_CLIENT = "codeLinkMapClient";

/** Whether the surface was built with code links. */
export function hasSurfaceCodeLink(injector: CodeLinkInjector): boolean {
    return injector.get(CODE_LINK_MAP_CLIENT, false) !== null;
}

/** A surface built without code link ignores the host's status pushes. */
export function applyImplementationStatus(
    injector: CodeLinkInjector,
    resolved: Record<string, boolean>,
): void {
    injector
        .get<Pick<CodeLinkMapClient, "applyStatus">>(CODE_LINK_MAP_CLIENT, false)
        ?.applyStatus(resolved);
}
