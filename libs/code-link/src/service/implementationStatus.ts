import { CODE_LINK_MAP_CLIENT } from "../domain/codeLinkNames";
import type { CodeLinkMapClient } from "./CodeLinkMapClient";

/** A surface's DI injector, such as `surface.getService("injector")`. */
export interface CodeLinkInjector {
    get<T>(name: string, strict: false): T | null;
}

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
