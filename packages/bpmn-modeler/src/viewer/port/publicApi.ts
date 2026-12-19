import type { ModelNavigationPort } from "@miragon/bpmn-model-navigation";
import type { ContrastMode, ThemeMode } from "../../kernel/domain/themeMode";
import type { CoreModelerServices } from "../../kernel/port/coreServices";
import type { BpmnSurfaceHandle } from "../../kernel/port/surfaceHandle";

/**
 * The public TypeScript surface of `@miragon/bpmn-modeler/viewer`: the readonly
 * analogue of the full modeler.
 *
 * Readonly is enforced by the absence of editing services, including when the
 * optional properties panel or navigation capability is enabled. The viewer
 * shares minimap, readonly token simulation and focus chrome with editable
 * surfaces. Its entry also exposes translated diff rendering and reaches the
 * optional panel's dependencies; it does not promise a panel-free module graph.
 * Load `viewer.css` separately: the entry imports no CSS or Camunda editor.
 * See the [surfaces decision](../../../../docs/adr/bpmn-modeler.md#surfaces-and-modes).
 *
 * Every handle member below is signature-identical to its {@link
 * BpmnModelerHandle} counterpart (subset compatibility is asserted in
 * `publicApi.spec.ts`), so a host can narrow a modeler handle to a viewer handle
 * without adapters. There is no `engine`, `linting`, `clipboard`, events, or
 * `locale`; the one host capability it accepts is the engine-neutral
 * `modelNavigation` — the single interaction a readonly surface still offers
 * (see {@link ViewerCapabilities}).
 */

/**
 * The core diagram-js/bpmn-js services a viewer exposes through
 * {@link BpmnViewerHandle.getService}. A `Pick` of {@link CoreModelerServices}
 * — the readonly subset: no `modeling` or `commandStack`, so the
 * absence of an editing surface is expressed in the type.
 */
export type CoreViewerServices = Pick<
    CoreModelerServices,
    "canvas" | "elementRegistry" | "eventBus" | "overlays" | "selection"
>;

/**
 * The host capabilities a viewer can opt into — navigation-only. Navigation is
 * the one interaction a readonly surface still offers: `modelNavigation`
 * ("Navigate to referenced model" on Call Activities / Business Rule Tasks /
 * linked forms) reads the model without mutating it, so it belongs on the viewer
 * too. Present ⇒ a diagram-js context pad carrying only the navigate entry is
 * registered; absent ⇒ no `contextPad` service is registered and no entry
 * renders. The engine-bound ports (`codeLink`, `scripting`) are absent by
 * construction — the viewer has no editing surface to bind them to.
 *
 * Its own interface rather than a reuse of {@link DesignerCapabilities}: the
 * viewer must not import from `src/design/*`. It omits `definitionSearch`,
 * which edits the model; `publicApi.spec.ts` asserts both stay assignable.
 */
export interface ViewerCapabilities {
    modelNavigation?: ModelNavigationPort;
}

/**
 * Per-instance configuration for {@link createViewer}. Deliberately minimal: a
 * viewer has no engine (bpmn-js's base viewer reads any BPMN), an opt-in
 * readonly properties panel, and — as its only host capability — the
 * engine-neutral `modelNavigation` (see {@link ViewerCapabilities}).
 */
export interface ViewerOptions {
    /**
     * Opt-in readonly properties panel — optional, unlike on the modeler/design
     * surfaces. When given, the engine-neutral panel renders into `parent` with
     * every entry disabled: the viewer registers no `modeling` service, the
     * exact marker the renderer derives readonly from. When omitted, none of
     * the panel modules enter the DI graph and no DOM is added.
     */
    propertiesPanel?: { parent: HTMLElement };

    /**
     * Engine-neutral host capabilities to opt into — currently only
     * `modelNavigation`. Omit it and no `contextPad` service enters the DI
     * graph, so no context-pad entry ever renders. See
     * {@link ViewerCapabilities}.
     */
    capabilities?: ViewerCapabilities;

    /**
     * Colour theme — defaults to `"automatic"`. Theming always engages: the
     * instance gets a `data-bpmn-theme` attribute from the first frame.
     */
    theme?: ThemeMode;

    /**
     * Contrast — defaults to `"normal"`. `"high"` sets `data-bpmn-contrast="high"`
     * next to the theme attribute; switch it live with `setContrast`.
     */
    contrast?: ContrastMode;

    /**
     * Escape hatch: extra moddle extensions for a host's own BPMN namespace.
     * Matches bpmn-js's own `moddleExtensions`.
     */
    moddleExtensions?: Record<string, object>;

    /**
     * Escape hatch: extra render-only bpmn-js DI modules. Matches bpmn-js's own
     * `additionalModules`.
     */
    additionalModules?: unknown[];
}

/**
 * The instance handle {@link createViewer} resolves to — the readonly subset of
 * {@link BpmnModelerHandle}.
 */
export interface BpmnViewerHandle extends BpmnSurfaceHandle {
    /**
     * Resolve a core diagram-js/bpmn-js service by name. The
     * {@link CoreViewerServices} names — `canvas`, `elementRegistry`,
     * `eventBus`, `overlays`, `selection` — are semver-stable across minor
     * versions. Editing services (`modeling`, `commandStack`) are not
     * registered on a viewer and throw.
     */
    getService<K extends keyof CoreViewerServices>(name: K): CoreViewerServices[K];
    getService<T = unknown>(name: string): T;
}

/**
 * The `@miragon/bpmn-modeler/viewer` entry point: stand up one readonly viewer
 * bound to `container` and resolve its {@link BpmnViewerHandle}. Async for API
 * stability symmetry with {@link createModeler}.
 *
 * On any initialisation failure after allocation the factory destroys the
 * partial instance (owned DOM and document listeners removed) before rejecting,
 * so the same container can be reused for a retry.
 */
export type CreateViewer = (
    container: HTMLElement,
    options?: ViewerOptions,
) => Promise<BpmnViewerHandle>;
