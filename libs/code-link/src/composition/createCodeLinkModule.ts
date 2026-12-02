import { CodeLinkContextPadProvider } from "../adapter/in/CodeLinkContextPadProvider";
import { CODE_LINK_MAP_CLIENT } from "../domain/codeLinkNames";
import type { CodeLinkPort } from "../port/CodeLinkPort";
import { CodeLinkMapClient } from "../service/CodeLinkMapClient";

/**
 * Builds the DI bundle for the given host port. `codeLinkMapClient` is listed
 * first in `__init__` so it is constructed (and subscribed to import/edit
 * events) before the provider that depends on it; the port rides along as a
 * `value` so both `codeLinkPort` injections resolve.
 *
 * @internal Package-internal composition wiring: consumers enable this feature
 *   through the modeler's `capabilities.codeLink` port, not by calling this
 *   factory directly.
 */
export function createCodeLinkModule(port: CodeLinkPort) {
    return {
        __init__: [CODE_LINK_MAP_CLIENT, "codeLinkContextPadProvider"],
        [CODE_LINK_MAP_CLIENT]: ["type", CodeLinkMapClient],
        codeLinkContextPadProvider: ["type", CodeLinkContextPadProvider],
        codeLinkPort: ["value", port],
    };
}
