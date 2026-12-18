import type Modeler from "bpmn-js/lib/Modeler";
import type NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import { describe, it, expect, expectTypeOf } from "vitest";
import type * as KernelEntry from "./kernel";
import type { ModelNavigationPort } from "@miragon/bpmn-model-navigation";
import type { ElementIdOptions as LibraryElementIdOptions } from "@miragon/bpmn-modeler-element-ids";
import { BpmnModeler } from "./composition/presets/bpmnModeler";
import type { BpmnViewer } from "./composition/presets/bpmnViewer";
import { BpmnDesigner } from "./composition/presets/bpmnDesigner";
import type {
    BpmnModelerHandle,
    ClipboardOptions,
    ContentSavedEvent,
    ElementIdOptions,
    CoreModelerServices,
    CreateModeler,
    CreateModelerOptions,
    LintingOptions,
    LintModule,
    ModelerMode,
    ModelerOptions,
    StableModelerSurface,
    ThemeMode,
    ContrastMode,
} from "./modeler/port/publicApi";
import type { ViewState } from "./kernel/domain/viewState";
import type { PendingInputHandle, PendingSaveHandle } from "./kernel/port/surfaceHandle";
import { isEditableSurface, isModelerSurface, type mountModeTabs } from "./mode";
import type { ModeTabs, ModeTabsOptions } from "./mode";
import type { buildWithPluginsOrWithout, LoadedPlugins, PluginModules } from "./plugins";
import type { Engine } from "@miragon/bpmn-modeler-types";
import type {
    BpmnViewerHandle,
    CoreViewerServices,
    ViewerCapabilities,
    ViewerOptions,
} from "./viewer/port/publicApi";
import type {
    BpmnDesignerHandle,
    CoreDesignerServices,
    DesignerCapabilities,
    DesignerOptions,
} from "./design/port/publicApi";
import type {
    CleanupOutcome,
    CleanupStatus,
    ElementTemplateRef,
    LayoutOutcome,
    ModelNavigationPort as ModelNavigationPortFromRoot,
    ModelReference as ModelReferenceFromRoot,
    ReferenceKind as ReferenceKindFromRoot,
} from "./index";
import type {
    CleanupItem as CleanupItemFromDesign,
    CleanupKind as CleanupKindFromDesign,
    CleanupOutcome as CleanupOutcomeFromDesign,
    CleanupStatus as CleanupStatusFromDesign,
    LayoutDiagnostic as LayoutDiagnosticFromDesign,
    LayoutErrorCode as LayoutErrorCodeFromDesign,
    LayoutOutcome as LayoutOutcomeFromDesign,
    LayoutStatus as LayoutStatusFromDesign,
    ModelNavigationPort as ModelNavigationPortFromDesign,
    ModelReference as ModelReferenceFromDesign,
    ReferenceKind as ReferenceKindFromDesign,
} from "./design";
import type {
    ModelNavigationPort as ModelNavigationPortFromViewer,
    ModelReference as ModelReferenceFromViewer,
    ReferenceKind as ReferenceKindFromViewer,
} from "./viewer";
import type {
    ModeSessionOptions,
    ModelerSurfaceContext,
    SurfaceContext,
    SurfaceFactories,
    SurfaceHandle,
} from "./modeSession/port/publicApi";

const _lintModule: LintModule = { createLintModule: () => ({}) };

// These fixtures require tsc: Vitest strips types without checking conformance.
// Use satisfies to validate each fixture without widening its inferred type.

const _conformance = (modeler: BpmnModeler): BpmnModelerHandle => modeler;
void _conformance;

const _viewerConformance = (v: BpmnViewer): BpmnViewerHandle => v;
void _viewerConformance;
const _designerConformance = (d: BpmnDesigner): BpmnDesignerHandle => d;
void _designerConformance;

// A host flushes the editable handles' pending panel input before it exports for a save.
const _modelerPendingInput = (modeler: BpmnModelerHandle): PendingInputHandle => modeler;
void _modelerPendingInput;
const _designerPendingInput = (designer: BpmnDesignerHandle): PendingInputHandle => designer;
void _designerPendingInput;

// The capability guards keep a host's own subtype of a handle, such as the class, narrowed to it.
const _guardNarrowing = (hostSurface: BpmnModeler | BpmnViewerHandle | BpmnDesignerHandle) => {
    if (isModelerSurface(hostSurface)) {
        expectTypeOf(hostSurface).toEqualTypeOf<BpmnModeler>();
    }
    if (isEditableSurface(hostSurface)) {
        expectTypeOf(hostSurface).toEqualTypeOf<BpmnModeler | BpmnDesignerHandle>();
    }
};
void _guardNarrowing;
// A recreating mode switch delivers their pending content save before it destroys them.
const _modelerPendingSave = (modeler: BpmnModeler): PendingSaveHandle => modeler;
void _modelerPendingSave;
const _designerPendingSave = (designer: BpmnDesigner): PendingSaveHandle => designer;
void _designerPendingSave;

const _viewState = {
    viewport: { x: 0, y: 0, width: 100, height: 100 },
    rootElementId: "SubProcess_1_plane",
    selectedElementIds: ["Task_1"],
} satisfies ViewState;
void _viewState;
const _viewStateTopLevel = {
    viewport: { x: 0, y: 0, width: 100, height: 100 },
    selectedElementIds: [],
} satisfies ViewState;
void _viewStateTopLevel;

type _HandleIsSuperset = BpmnModelerHandle extends StableModelerSurface ? true : never;
const _handleSuperset: _HandleIsSuperset = true;
void _handleSuperset;

const _scenarioTemplates = {
    engine: "c7",
    engineVersion: "7.23.0",
    propertiesPanel: { parent: document.createElement("div") },
    elementTemplates: [{ id: "tpl", name: "Fetched template" }],
} satisfies ModelerOptions;
void _scenarioTemplates;

const _scenarioEscapeHatches = {
    engine: "c7",
    propertiesPanel: { parent: document.createElement("div") },
    additionalModules: [{ __init__: [] }],
    moddleExtensions: {
        bpmiq: { name: "bpmiq", uri: "http://bpmiq/schema", prefix: "bpmiq", types: [] },
    },
} satisfies ModelerOptions;
void _scenarioEscapeHatches;

const _asyncNavigation: ModelNavigationPort = {
    async openReference({ id, kind }) {
        await Promise.resolve();
        void id;
        void kind;
    },
};
const _scenarioAsyncNav = {
    engine: "c8",
    propertiesPanel: { parent: document.createElement("div") },
    capabilities: { modelNavigation: _asyncNavigation },
} satisfies ModelerOptions;
void _scenarioAsyncNav;

const _formAwareNavigation = {
    openReference: (_reference) => undefined,
    isReferenceAvailable: ({ id, kind }) =>
        ({ process: true, decision: true, form: id === "Form_Request" })[kind],
    onReferenceAvailabilityChanged: (_listener) => () => undefined,
} satisfies ModelNavigationPort;
void _formAwareNavigation;

const _scenarioLintConfig = {
    engine: "c7",
    propertiesPanel: { parent: document.createElement("div") },
    linting: {
        module: _lintModule,
        config: { extends: "bpmnlint:recommended", rules: { "label-required": "warn" } },
    },
    onLintResults: ({ results, unresolved }) => {
        void results;
        void unresolved;
    },
} satisfies ModelerOptions;
void _scenarioLintConfig;

const _scenarioLintByMode = {
    engine: "c7",
    propertiesPanel: { parent: document.createElement("div") },
    linting: {
        module: _lintModule,
        config: {
            design: { extends: "bpmnlint:recommended" },
            implement: { extends: "plugin:camunda-compat/camunda-platform-7-24" },
        },
    },
} satisfies ModelerOptions;
void _scenarioLintByMode;

const _scenarioLintExternal = {
    engine: "c8",
    propertiesPanel: { parent: document.createElement("div") },
    linting: { module: _lintModule, results: "external" },
} satisfies ModelerOptions;
void _scenarioLintExternal;

const _lintMissingModule = {
    engine: "c7",
    propertiesPanel: { parent: document.createElement("div") },
    // @ts-expect-error — an object lint tier must supply a `module`.
    linting: { config: {} },
} satisfies ModelerOptions;
void _lintMissingModule;

const _lintExternalMissingModule = {
    engine: "c7",
    propertiesPanel: { parent: document.createElement("div") },
    // @ts-expect-error — the external tier must supply a `module`.
    linting: { results: "external" },
} satisfies ModelerOptions;
void _lintExternalMissingModule;

type _EntryConformsToLintModule = typeof import("./lint") extends LintModule ? true : never;
const _entryConforms: _EntryConformsToLintModule = true;
void _entryConforms;

// ThemeMode aliases the private SurfaceThemeMode, so an edit there would change the published type.
expectTypeOf<ThemeMode>().toEqualTypeOf<"light" | "dark" | "automatic">();
// ContrastMode aliases the private SurfaceContrast the same way.
expectTypeOf<ContrastMode>().toEqualTypeOf<"normal" | "high">();
// ModelerMode aliases the private EditableSurfaceMode, so a mode added there would widen the published type.
expectTypeOf<ModelerMode>().toEqualTypeOf<"design" | "implement">();

// The library's options reach the surface through the public ones, so an option either adds is in both.
expectTypeOf<keyof ElementIdOptions>().toEqualTypeOf<keyof LibraryElementIdOptions>();
const _lintOff: LintingOptions = false;
const _lintExternal: LintingOptions = { module: _lintModule, results: "external" };
const _lintConfig: LintingOptions = { module: _lintModule, config: {} };
void [_lintOff, _lintExternal, _lintConfig];
const _clipboard: ClipboardOptions = {
    bridge: { requestClipboard: () => Promise.resolve(""), writeClipboard: () => undefined },
};
const _clipboardWithText: ClipboardOptions = {
    bridge: { requestClipboard: () => Promise.resolve(""), writeClipboard: () => undefined },
    text: { requestClipboard: () => Promise.resolve(""), writeClipboard: () => undefined },
};
void _clipboardWithText;
const _createWithClipboard = {
    engine: "c7",
    propertiesPanel: { parent: document.createElement("div") },
    clipboard: _clipboard,
} satisfies CreateModelerOptions;
void _createWithClipboard;
const _createNativeClipboard = {
    engine: "c7",
    propertiesPanel: { parent: document.createElement("div") },
    handleGlobalEscape: true,
} satisfies CreateModelerOptions;
void _createNativeClipboard;
const _builtinsShape = {
    engine: "c7",
    propertiesPanel: { parent: document.createElement("div") },
    theme: "dark",
    locale: "de",
    linting: false,
    clipboard: _clipboard,
    onContentSaved: ({ xml }: ContentSavedEvent) => void xml,
} satisfies ModelerOptions;
void _builtinsShape;

const _asyncContentSaved = {
    engine: "c7",
    propertiesPanel: { parent: document.createElement("div") },
    onContentSaved: async ({ xml }: ContentSavedEvent) => void xml,
    onError: (error: unknown) => void error,
} satisfies ModelerOptions;
void _asyncContentSaved;

const _modes = ["design", "implement"] satisfies ModelerMode[];
void _modes;
const _scenarioDesignMode = {
    engine: "c8",
    propertiesPanel: { parent: document.createElement("div") },
    mode: "design",
    onModeChanged: (mode: ModelerMode) => void mode,
} satisfies ModelerOptions;
void _scenarioDesignMode;
const _rejectsUnknownMode = {
    engine: "c7",
    propertiesPanel: { parent: document.createElement("div") },
    // @ts-expect-error — "view" is not a modeler mode (design | implement only).
    mode: "view",
} satisfies ModelerOptions;
void _rejectsUnknownMode;
const _modeHandle = (m: BpmnModelerHandle) => {
    m.setMode("design");
    const mode: ModelerMode = m.getMode();
    void mode;
};
void _modeHandle;

const _rootElementAccessors = (
    m: BpmnModelerHandle,
    v: BpmnViewerHandle,
    d: BpmnDesignerHandle,
) => {
    void [m.rootElement, v.rootElement, d.rootElement];
};
void _rootElementAccessors;

type _FactoryReturn = ReturnType<CreateModeler>;
const _factoryReturns: _FactoryReturn extends Promise<BpmnModelerHandle> ? true : never = true;
void _factoryReturns;

const _demoShape = {
    engine: "c7",
    propertiesPanel: { parent: document.createElement("div") },
    capabilities: {
        modelNavigation: {
            openReference: ({ id, kind }) => {
                void id;
                void kind;
            },
        },
    },
} satisfies ModelerOptions;
void _demoShape;

const _coreServices = (m: BpmnModelerHandle) => {
    const canvas: CoreModelerServices["canvas"] = m.getService("canvas");
    const commandStack: CoreModelerServices["commandStack"] = m.getService("commandStack");
    const elementRegistry: CoreModelerServices["elementRegistry"] = m.getService("elementRegistry");
    const eventBus: CoreModelerServices["eventBus"] = m.getService("eventBus");
    const modeling: CoreModelerServices["modeling"] = m.getService("modeling");
    const overlays: CoreModelerServices["overlays"] = m.getService("overlays");
    const selection: CoreModelerServices["selection"] = m.getService("selection");
    void [canvas, commandStack, elementRegistry, eventBus, modeling, overlays, selection];
};
void _coreServices;

const _escapeHatch = (m: BpmnModelerHandle) => {
    const custom = m.getService<{ translate(s: string): string }>("customTranslator");
    const untyped: unknown = m.getService("anythingElse");
    void [custom, untyped];
};
void _escapeHatch;

const _modelerSatisfiesViewerHandle = (m: BpmnModelerHandle): BpmnViewerHandle => m;
void _modelerSatisfiesViewerHandle;

const _coreViewerServices = (v: BpmnViewerHandle) => {
    const canvas: CoreModelerServices["canvas"] = v.getService("canvas");
    const elementRegistry: CoreModelerServices["elementRegistry"] = v.getService("elementRegistry");
    const eventBus: CoreModelerServices["eventBus"] = v.getService("eventBus");
    const overlays: CoreModelerServices["overlays"] = v.getService("overlays");
    const selection: CoreModelerServices["selection"] = v.getService("selection");
    void [canvas, elementRegistry, eventBus, overlays, selection];
};
void _coreViewerServices;

type _ViewerServicesAreModelerSubset = keyof CoreViewerServices extends keyof CoreModelerServices
    ? true
    : never;
const _viewerServicesSubset: _ViewerServicesAreModelerSubset = true;
void _viewerServicesSubset;

const _viewerOptions = {
    theme: "dark",
    propertiesPanel: { parent: document.createElement("div") },
    moddleExtensions: {
        bpmiq: { name: "bpmiq", uri: "http://bpmiq/schema", prefix: "bpmiq", types: [] },
    },
    additionalModules: [{ __init__: [] }],
} satisfies ViewerOptions;
void _viewerOptions;

const _viewerRejectsEngine = {
    // @ts-expect-error — a viewer has no engine (bpmn-js's base viewer reads any BPMN).
    engine: "c7",
} satisfies ViewerOptions;
void _viewerRejectsEngine;

const _viewerRejectsLinting = {
    // @ts-expect-error — linting is an editor-only built-in, absent from the viewer.
    linting: false,
} satisfies ViewerOptions;
void _viewerRejectsLinting;

const _viewerHasNoEditing = (v: BpmnViewerHandle) => {
    // @ts-expect-error — `newDiagram` is a modeler-only method.
    void v.newDiagram;
    // @ts-expect-error — `setElementTemplates` is a modeler-only method.
    void v.setElementTemplates;
};
void _viewerHasNoEditing;

const _hiddenTemplates = (m: BpmnModelerHandle) => {
    const refs: readonly ElementTemplateRef[] = [{ id: "rest", version: 2 }, { id: "mail" }];
    m.setHiddenElementTemplates(refs);
    m.setHiddenElementTemplates([]);
};
void _hiddenTemplates;

expectTypeOf<ElementTemplateRef>().toEqualTypeOf<{
    readonly id: string;
    readonly version?: number;
}>();

const _hiddenTemplatesAreModelerOnly = (v: BpmnViewerHandle, d: BpmnDesignerHandle) => {
    // @ts-expect-error — element templates are modeler-only, absent from the viewer.
    void v.setHiddenElementTemplates;
    // @ts-expect-error — element templates are engine-bound, absent from the designer.
    void d.setHiddenElementTemplates;
};
void _hiddenTemplatesAreModelerOnly;

const _modelerSatisfiesDesignerHandle = (m: BpmnModelerHandle): BpmnDesignerHandle => m;
void _modelerSatisfiesDesignerHandle;

const _editableSubscriptions = (m: BpmnModelerHandle, d: BpmnDesignerHandle) => {
    const unsubscribers: (() => void)[] = [
        m.onCommandStackChanged(() => undefined),
        d.onCommandStackChanged(() => undefined),
        m.onFormatted(({ status, code, message, diagnostics }: LayoutOutcome) => {
            void [status, code, message, diagnostics];
        }),
        d.onFormatted((outcome: LayoutOutcome) => void outcome.status),
    ];
    void unsubscribers;
};
void _editableSubscriptions;

const _viewerHasNoEditableSubscriptions = (v: BpmnViewerHandle) => {
    // @ts-expect-error — the readonly viewer has no command stack to observe.
    void v.onCommandStackChanged;
    // @ts-expect-error — the readonly viewer cannot format.
    void v.onFormatted;
};
void _viewerHasNoEditableSubscriptions;

const _designOnlyConsumerNamesOutcomeTypes = async (d: BpmnDesignerHandle) => {
    const formatted: LayoutOutcomeFromDesign = await d.formatDiagram();
    const status: LayoutStatusFromDesign = formatted.status;
    const code: LayoutErrorCodeFromDesign | undefined = formatted.code;
    const diagnostics: LayoutDiagnosticFromDesign[] = formatted.diagnostics;
    const stopFormats = d.onFormatted((outcome: LayoutOutcomeFromDesign) => void outcome);
    const cleanup: CleanupOutcomeFromDesign = d.cleanupDiagram();
    const items: CleanupItemFromDesign[] = cleanup.items;
    const kinds: CleanupKindFromDesign[] = items.map((item) => item.kind);
    const cleanupStatus: CleanupStatusFromDesign = cleanup.status;
    const rootOutcomes: [LayoutOutcome, CleanupOutcome] = [formatted, cleanup];
    const rootCleanupStatus: CleanupStatus = cleanup.status;
    void [
        status,
        code,
        diagnostics,
        stopFormats,
        kinds,
        cleanupStatus,
        rootOutcomes,
        rootCleanupStatus,
    ];
};
void _designOnlyConsumerNamesOutcomeTypes;

const _liveFavourites = (m: BpmnModelerHandle, d: BpmnDesignerHandle) => {
    const favourites: readonly string[] = ["bpmn:UserTask"];
    m.setFavouriteBpmnElements(favourites);
    d.setFavouriteBpmnElements(favourites);
};
void _liveFavourites;

const _coreDesignerServices = (d: BpmnDesignerHandle) => {
    const canvas: CoreModelerServices["canvas"] = d.getService("canvas");
    const commandStack: CoreModelerServices["commandStack"] = d.getService("commandStack");
    const modeling: CoreModelerServices["modeling"] = d.getService("modeling");
    void [canvas, commandStack, modeling];
};
void _coreDesignerServices;

type _DesignerServicesEqualModeler = keyof CoreDesignerServices extends keyof CoreModelerServices
    ? keyof CoreModelerServices extends keyof CoreDesignerServices
        ? true
        : never
    : never;
const _designerServicesEqual: _DesignerServicesEqualModeler = true;
void _designerServicesEqual;

const _designerOptions = {
    propertiesPanel: { parent: document.createElement("div") },
    theme: "dark",
    locale: "de",
    favouriteBpmnElements: ["bpmn:Task"],
    moddleExtensions: {
        bpmiq: { name: "bpmiq", uri: "http://bpmiq/schema", prefix: "bpmiq", types: [] },
    },
    additionalModules: [{ __init__: [] }],
} satisfies DesignerOptions;
void _designerOptions;

const _designerRejectsEngine = {
    propertiesPanel: { parent: document.createElement("div") },
    // @ts-expect-error — Design mode has no engine (no execution platform to bind).
    engine: "c7",
} satisfies DesignerOptions;
void _designerRejectsEngine;

const _designerAcceptsLinting = {
    propertiesPanel: { parent: document.createElement("div") },
    linting: { module: _lintModule },
    onLintResults: ({ results, unresolved }) => void [results, unresolved],
    onLintingToggled: (enabled: boolean) => void enabled,
} satisfies DesignerOptions;
void _designerAcceptsLinting;
const _designerAsyncContentSaved = {
    propertiesPanel: { parent: document.createElement("div") },
    onContentSaved: async ({ xml }: ContentSavedEvent) => void xml,
    onError: (error: unknown) => void error,
} satisfies DesignerOptions;
void _designerAsyncContentSaved;
const _designerLintOff = {
    propertiesPanel: { parent: document.createElement("div") },
    linting: false,
} satisfies DesignerOptions;
void _designerLintOff;
const _designerByModeLint = {
    propertiesPanel: { parent: document.createElement("div") },
    linting: { module: _lintModule, config: { design: { extends: "bpmnlint:recommended" } } },
} satisfies DesignerOptions;
void _designerByModeLint;

const _designerRejectsElementTemplates = {
    propertiesPanel: { parent: document.createElement("div") },
    // @ts-expect-error — element templates are engine-bound, absent from the designer.
    elementTemplates: [],
} satisfies DesignerOptions;
void _designerRejectsElementTemplates;

const _designerAcceptsNavigation = {
    propertiesPanel: { parent: document.createElement("div") },
    capabilities: { modelNavigation: _asyncNavigation },
} satisfies DesignerOptions;
void _designerAcceptsNavigation;

const _designerAcceptsDefinitionSearch = {
    propertiesPanel: { parent: document.createElement("div") },
    capabilities: { definitionSearch: { search: async () => [] } },
} satisfies DesignerOptions;
void _designerAcceptsDefinitionSearch;

const _designerRejectsCodeLink = {
    propertiesPanel: { parent: document.createElement("div") },
    // @ts-expect-error — codeLink is engine-bound, absent from DesignerCapabilities.
    capabilities: { codeLink: {} },
} satisfies DesignerOptions;
void _designerRejectsCodeLink;

const _designerRejectsScripting = {
    propertiesPanel: { parent: document.createElement("div") },
    // @ts-expect-error — scripting is engine-bound (C7-only), absent from DesignerCapabilities.
    capabilities: { scripting: {} },
} satisfies DesignerOptions;
void _designerRejectsScripting;

const _designerCapabilities = { modelNavigation: _asyncNavigation } satisfies DesignerCapabilities;
void _designerCapabilities;

const _navPortRoot: ModelNavigationPortFromRoot = _asyncNavigation;
const _navPortDesign: ModelNavigationPortFromDesign = _navPortRoot;
void (_navPortDesign satisfies ModelNavigationPortFromDesign);
const _refRoot: ModelReferenceFromRoot = { id: "Process_1", kind: "process" };
const _refDesign: ModelReferenceFromDesign = _refRoot;
void _refDesign;
const _kindRoot: ReferenceKindFromRoot = "process";
const _kindDesign: ReferenceKindFromDesign = _kindRoot;
void _kindDesign;

const _viewerAcceptsNavigation = {
    capabilities: { modelNavigation: _asyncNavigation },
} satisfies ViewerOptions;
void _viewerAcceptsNavigation;

const _viewerRejectsCodeLink = {
    // @ts-expect-error — codeLink is engine-bound, absent from ViewerCapabilities.
    capabilities: { codeLink: {} },
} satisfies ViewerOptions;
void _viewerRejectsCodeLink;

const _viewerRejectsScripting = {
    // @ts-expect-error — scripting is engine-bound (C7-only), absent from ViewerCapabilities.
    capabilities: { scripting: {} },
} satisfies ViewerOptions;
void _viewerRejectsScripting;

const _viewerRejectsDefinitionSearch = {
    // @ts-expect-error — definition search edits the model, absent from ViewerCapabilities.
    capabilities: { definitionSearch: { search: async () => [] } },
} satisfies ViewerOptions;
void _viewerRejectsDefinitionSearch;

const _viewerCapabilities = { modelNavigation: _asyncNavigation } satisfies ViewerCapabilities;
void _viewerCapabilities;

const _viewerCapsAsDesigner: DesignerCapabilities = _viewerCapabilities;
void _viewerCapsAsDesigner;
const _designerCapsAsViewer: ViewerCapabilities = { modelNavigation: _asyncNavigation };
void (_designerCapsAsViewer satisfies DesignerCapabilities);

const _navPortViewer: ModelNavigationPortFromViewer = _navPortRoot;
void (_navPortViewer satisfies ModelNavigationPortFromDesign);
const _refViewer: ModelReferenceFromViewer = _refRoot;
void _refViewer;
const _kindViewer: ReferenceKindFromViewer = _kindRoot;
void _kindViewer;

const _surfaceHandleAcceptsAll = (
    m: BpmnModelerHandle,
    v: BpmnViewerHandle,
    d: BpmnDesignerHandle,
) => {
    const handles: SurfaceHandle[] = [m, v, d];
    void handles;
};
void _surfaceHandleAcceptsAll;

const _surfaceContext = {
    container: document.createElement("div"),
    engine: "c7",
    theme: "dark",
} satisfies SurfaceContext;
void _surfaceContext;
const _modelerContext = { ..._surfaceContext, mode: "design" } satisfies ModelerSurfaceContext;
void _modelerContext;

const _allFactories = {
    view: async (_ctx: SurfaceContext) => ({}) as BpmnViewerHandle,
    design: async (_ctx: SurfaceContext) => ({}) as BpmnDesignerHandle,
    implement: async (ctx: ModelerSurfaceContext) => {
        const mode: ModelerMode = ctx.mode;
        void mode;
        return {} as BpmnModelerHandle;
    },
} satisfies SurfaceFactories;
void _allFactories;

const _singleFactory = {
    view: async (_ctx: SurfaceContext) => ({}) as BpmnViewerHandle,
} satisfies SurfaceFactories;
void _singleFactory;

const _designerImplementFactory = async (
    _ctx: ModelerSurfaceContext,
): Promise<BpmnDesignerHandle> => ({}) as BpmnDesignerHandle;
const _rejectsDesignerForImplement = {
    // @ts-expect-error — implement must resolve a BpmnModelerHandle, not a designer.
    implement: _designerImplementFactory,
} satisfies SurfaceFactories;
void _rejectsDesignerForImplement;

const _modeSessionOptions = {
    container: document.createElement("div"),
    engine: undefined,
    surfaces: _singleFactory,
    initialMode: "view",
    theme: "automatic",
    onModeChanged: (mode, transition) => void [mode, transition],
} satisfies ModeSessionOptions;
void _modeSessionOptions;

type _ModeBarrel = typeof import("./mode");
const _modeBarrelExports = (b: _ModeBarrel) => {
    void b.createModeSession;
    void b.mountModeStrip;
    void b.mountModeTabs;
    void b.MODE_LABEL;
    void b.SURFACE_MODES;
    void b.defaultMode;
    void b.resolveInitialMode;
    void b.planTransition;
    void b.isModeAvailable;
    void b.isEditableSurface;
    void b.isModelerSurface;
};
void _modeBarrelExports;

describe("/mode tabs", () => {
    it("take their options and return the tabs the entry names", () => {
        expectTypeOf<Parameters<typeof mountModeTabs>[0]>().toEqualTypeOf<ModeTabsOptions>();
        expectTypeOf<ReturnType<typeof mountModeTabs>>().toEqualTypeOf<ModeTabs>();
        expectTypeOf<ModeTabsOptions["tabsEl"]>().toEqualTypeOf<HTMLElement>();
    });
});

type _RootEntry = typeof import("./index");
const _rootSurfaceGuardExports = (root: _RootEntry) => {
    void root.isEditableSurface;
    void root.isModelerSurface;
};
void _rootSurfaceGuardExports;

// `/plugins` keeps its 1.x surface until a major release; add-ons reach the kernel through the
// in-repo `unpublished-plugins` alias instead (#2803).
describe("/plugins", () => {
    it("keeps buildWithPluginsOrWithout, PluginModules and LoadedPlugins as they are", () => {
        expectTypeOf<keyof typeof import("./plugins")>().toEqualTypeOf<
            "buildWithPluginsOrWithout" | "loadPlugins"
        >();
        expectTypeOf<typeof buildWithPluginsOrWithout>().toEqualTypeOf<
            <Surface>(
                plugins: Pick<LoadedPlugins, "modulesFor">,
                engine: Engine | undefined,
                build: (modules: PluginModules) => Surface | Promise<Surface>,
                onFallback: (error: unknown) => void,
            ) => Promise<Surface>
        >();
        expectTypeOf<PluginModules>().toEqualTypeOf<{
            readonly additionalModules: unknown[];
            readonly moddleExtensions: Record<string, object>;
        }>();
        expectTypeOf<keyof LoadedPlugins>().toEqualTypeOf<
            "plugins" | "failures" | "ignored" | "modulesFor"
        >();
    });

    it("declares no add-on option on the published presets", () => {
        // @ts-expect-error -- read off the options by the presets, declared in-repo only
        type _ModelerPlugins = ModelerOptions["plugins"];
        // @ts-expect-error -- read off the options by the presets, declared in-repo only
        type _DesignerPlugins = DesignerOptions["plugins"];
        // @ts-expect-error -- the designer's warning sink is in-repo only
        type _DesignerWarnings = DesignerOptions["onWarning"];
        expect(true).toBe(true);
    });
});

// `/kernel` is experimental, so these pins move with a minor release; they keep it from changing
// by accident. `keyof typeof` lists only values, so a type added to `/kernel` passes them, and
// check-dts lets a root type through on purpose: it stays the root's semver type.
describe("/kernel", () => {
    it("exports createSurface, the mode session over its surfaces, the base loaders, engine detection, the kernel's DI names and its patch event", () => {
        expectTypeOf<keyof typeof KernelEntry>().toEqualTypeOf<
            | "createSurface"
            | "createSurfaceModeSession"
            | "detectEngine"
            | "modelerBase"
            | "viewerBase"
            | "SURFACE_MODE_SERVICE"
            | "SURFACE_MODE_CHANGED"
            | "SURFACE_ROOTS"
            | "DEBOUNCE_INPUT"
            | "DIAGRAM_TEMPLATE"
            | "DIAGRAM_PATCHED"
        >();
        expectTypeOf<typeof KernelEntry.modelerBase>().toEqualTypeOf<
            () => Promise<typeof Modeler>
        >();
        expectTypeOf<typeof KernelEntry.viewerBase>().toEqualTypeOf<
            () => Promise<typeof NavigatedViewer>
        >();
        expectTypeOf<typeof KernelEntry.SURFACE_MODE_SERVICE>().toEqualTypeOf<"surfaceMode">();
        expectTypeOf<
            typeof KernelEntry.SURFACE_MODE_CHANGED
        >().toEqualTypeOf<"surface.mode.changed">();
        expectTypeOf<typeof KernelEntry.SURFACE_ROOTS>().toEqualTypeOf<"surfaceRoots">();
        expectTypeOf<typeof KernelEntry.DEBOUNCE_INPUT>().toEqualTypeOf<"debounceInput">();
        expectTypeOf<typeof KernelEntry.DIAGRAM_TEMPLATE>().toEqualTypeOf<"diagramTemplate">();
        expectTypeOf<typeof KernelEntry.DIAGRAM_PATCHED>().toEqualTypeOf<"diagram.patched">();
        expectTypeOf<typeof import("./index").DIAGRAM_PATCHED>().toEqualTypeOf<"diagram.patched">();
        expectTypeOf<typeof KernelEntry.detectEngine>().toEqualTypeOf<
            (xml: string) => KernelEntry.DetectedEngine
        >();
        expectTypeOf<KernelEntry.DetectedEngine>().toEqualTypeOf<Engine | undefined>();
        expectTypeOf<KernelEntry.DetectedEngine>().toEqualTypeOf<
            KernelEntry.SurfaceModeSessionOptions["engine"]
        >();
    });

    it("exports the types a client composes features and reads the DI names with", () => {
        expectTypeOf<KernelEntry.SurfaceRoots>().toEqualTypeOf<readonly HTMLElement[]>();
        expectTypeOf<KernelEntry.SurfaceModeService>().toEqualTypeOf<{
            get(): KernelEntry.EditableSurfaceMode;
        }>();
        expectTypeOf<KernelEntry.SurfaceModeChangedEvent>().toEqualTypeOf<{
            readonly mode: KernelEntry.EditableSurfaceMode;
        }>();
        expectTypeOf<KernelEntry.EditableSurfaceMode>().toEqualTypeOf<ModelerMode>();
        expectTypeOf<KernelEntry.FlushableDebounceInput>().toHaveProperty("flush");
        expectTypeOf<KernelEntry.FlushableDebounceInput>().toHaveProperty("hasPending");
        expectTypeOf<KernelEntry.FlushableDebounceInput>().toHaveProperty("cancel");
        expectTypeOf<KernelEntry.FlushableDebounceInput>().toHaveProperty("focusedField");
        expectTypeOf<KernelEntry.FlushableDebounceInput>().toHaveProperty("readField");
        expectTypeOf<KernelEntry.FlushableDebounceInput>().toHaveProperty("openPopup");
        expectTypeOf<KernelEntry.FlushableDebounceInput>().toHaveProperty("writeField");
        expectTypeOf<KernelEntry.DiagramTemplate>().toEqualTypeOf<{ newDiagramXml(): string }>();
        expectTypeOf<KernelEntry.FeatureEntry>().toEqualTypeOf<
            KernelEntry.BpmnFeature | Promise<KernelEntry.BpmnFeature>
        >();
        expectTypeOf<KernelEntry.BpmnSurface>().toEqualTypeOf<
            KernelEntry.ViewingSurface | KernelEntry.EditingSurface | KernelEntry.ModalSurface
        >();
        expectTypeOf<KernelEntry.ModalSurfaceOptions>().toExtend<KernelEntry.EditingSurfaceOptions>();
        expectTypeOf<KernelEntry.ViewerSurfaceOptions["features"]>().toEqualTypeOf<
            readonly KernelEntry.FeatureEntry[]
        >();
        expectTypeOf<keyof KernelEntry.ViewingSurfaceServices>().toEqualTypeOf<
            "canvas" | "elementRegistry" | "eventBus" | "overlays" | "selection"
        >();
        expectTypeOf<
            ReturnType<KernelEntry.SurfaceModeSession["getHandle"]>
        >().toEqualTypeOf<KernelEntry.BpmnSurface>();
        expectTypeOf<keyof KernelEntry.SurfaceModeFactories>().toEqualTypeOf<
            "view" | "design" | "implement"
        >();
        expectTypeOf<
            KernelEntry.SurfaceModeSessionOptions["surfaces"]
        >().toEqualTypeOf<KernelEntry.SurfaceModeFactories>();
    });
});

describe("public API conformance", () => {
    it("is a type-only conformance spec; the guarantee is the tsc pass", () => {
        expect(true).toBe(true);
    });
});
