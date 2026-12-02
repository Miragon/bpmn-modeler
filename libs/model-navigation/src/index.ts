/**
 * bpmn-js DI module that adds a "Navigate to referenced model" entry to the
 * context pad around Call Activities (BPMN→BPMN), Business Rule Tasks
 * (BPMN→DMN), and C8 User Tasks and top-level none Start Events with a
 * resolvable linked form (BPMN→form).
 *
 * The module is built by {@link createModelNavigationModule}, which takes the
 * {@link ModelNavigationPort} and embeds it as the `modelNavigationPort` DI
 * value. Registering the provider without its port is therefore
 * unrepresentable — a host-less consumer that omits the port gets no UI.
 *
 * ```ts
 * import { createModelNavigationModule } from "@miragon/bpmn-model-navigation";
 *
 * new BpmnModeler({
 *     additionalModules: [createModelNavigationModule({ openReference })],
 * });
 * ```
 */
export { createModelNavigationModule } from "./composition/createModelNavigationModule";
export { MODEL_NAVIGATION_KEYS } from "./domain/modelNavigationTexts";
export type {
    PreviewRect,
    FormPreviewAnchor,
    FormPreviewRequest,
    FormPreviewHandle,
    FormPreviewPort,
    ModelNavigationPort,
    ModelReference,
} from "./port/ModelNavigationPort";
export { extractReference } from "./service/extractReference";
export { FormReferenceStatusClient } from "./service/FormReferenceStatusClient";
