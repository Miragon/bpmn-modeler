/**
 * bpmn-js DI module that adds a "Go to implementation" entry to the context
 * pad around service / send / business-rule tasks carrying a Camunda
 * implementation reference (C7 `camunda:class` / delegate / expression /
 * external topic, or C8 `zeebe:taskDefinition` job type).
 *
 * The module is built by {@link createCodeLinkModule}, which takes the
 * {@link CodeLinkPort} and embeds it as the `codeLinkPort` DI value.
 * Registering the providers without their port is therefore unrepresentable —
 * a host-less consumer that omits the port gets no UI.
 *
 * ```ts
 * import { createCodeLinkModule } from "@miragon/bpmn-modeler-code-link";
 *
 * new BpmnModeler({ additionalModules: [createCodeLinkModule(port)] });
 * ```
 *
 * The module also registers a {@link CodeLinkMapClient}: it keeps the host's
 * activity→code map in sync (so the context-pad entry can hide when a task's
 * implementation does not exist) and is the service the bpmn-webview hands the
 * host's status pushes via `applyStatus`.
 */
export { createCodeLinkModule } from "./composition/createCodeLinkModule";
export { CODE_LINK_MAP_CLIENT } from "./domain/codeLinkNames";
export { extractImplementation } from "./domain/extractImplementation";
export type { ImplementationKind, ImplementationReference } from "./domain/extractImplementation";
export { collectImplementations, IMPLEMENTABLE_TYPES } from "./service/collectImplementations";
export { CodeLinkMapClient } from "./service/CodeLinkMapClient";
export type { CodeLinkPort } from "./port/CodeLinkPort";
export { applyImplementationStatus, hasSurfaceCodeLink } from "./service/implementationStatus";
export type { CodeLinkInjector } from "./service/implementationStatus";
