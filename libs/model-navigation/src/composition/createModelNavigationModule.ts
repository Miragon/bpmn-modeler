import { FormPreviewController } from "../adapter/in/FormPreviewController";
import { NavigateContextPadProvider } from "../adapter/in/NavigateContextPadProvider";
import type { ModelNavigationPort } from "../port/ModelNavigationPort";
import { FormReferenceStatusClient } from "../service/FormReferenceStatusClient";

/**
 * Builds the DI bundle for the given host port. The port rides along as a
 * `value` so the provider's `["contextPad", "translate", "modelNavigationPort"]`
 * injection resolves.
 *
 * @internal Package-internal composition wiring: consumers enable this feature
 *   through the modeler's `capabilities.modelNavigation` port, not by calling
 *   this factory directly.
 */
export function createModelNavigationModule(port: ModelNavigationPort) {
    return {
        __init__: [
            "formReferenceStatusClient",
            "formPreviewController",
            "navigateContextPadProvider",
        ],
        formPreviewController: ["type", FormPreviewController],
        formReferenceStatusClient: ["type", FormReferenceStatusClient],
        navigateContextPadProvider: ["type", NavigateContextPadProvider],
        modelNavigationPort: ["value", port],
    };
}
