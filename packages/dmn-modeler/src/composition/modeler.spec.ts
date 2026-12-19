import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NoDefinitionsBoxModule, NoViewDrdModule } from "../viewDrd/adapter/in/vendorChrome";
import { PanelGroupLabelsModule } from "../propertiesPanel/adapter/in/panelGroupLabels";
import { SimulationShortcutModule } from "../simulation/adapter/in/simulationShortcut";
import type { DmnView, DmnViewChangedEvent, DmnWarning } from "../modeler/port/publicApi";

interface MockEventBus {
    on: ReturnType<typeof vi.fn>;
    off: ReturnType<typeof vi.fn>;
    fire(): void;
}

interface MockViewer {
    services: Record<string, unknown>;
    get<T>(name: string): T;
}

interface MockModelerConfiguration {
    container: HTMLElement;
    drd: { propertiesPanel: unknown; additionalModules: unknown[] };
    decisionTable: { additionalModules: unknown[] };
    literalExpression: { additionalModules: unknown[] };
    boxedExpression: { additionalModules: unknown[] };
    common: {
        expressionLanguages: { options: unknown[]; defaults?: { editor?: string } };
        dataTypes: string[];
        keyboard?: { readonly bind?: boolean };
        dmnSimulation?: {
            active: boolean;
            container: (view: string) => HTMLElement | null;
            layout: string;
            evaluateOn: string;
        };
    };
    moddleExtensions: Record<string, object>;
}

interface MockVendor {
    options: MockModelerConfiguration;
    activeView?: DmnView;
    activeViewer?: MockViewer;
    views: DmnView[];
    importResult: { warnings: DmnWarning[] };
    openResult: { warnings: DmnWarning[] };
    importError?: unknown;
    openError?: unknown;
    xml?: string;
    managerListener?: (event: DmnViewChangedEvent) => void;
    importXML: ReturnType<typeof vi.fn>;
    open: ReturnType<typeof vi.fn>;
    saveXML: ReturnType<typeof vi.fn>;
    on: ReturnType<typeof vi.fn>;
    off: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    emitViews(event?: DmnViewChangedEvent): void;
}

const mocks = vi.hoisted(() => ({
    vendors: [] as MockVendor[],
    resizeCanvases: [] as Array<{ resized(): void }>,
    resizeCallbacks: [] as Array<() => void>,
    resizeDisposers: [] as Array<ReturnType<typeof vi.fn>>,
    drdPanel: { id: "drd-panel" },
    drdProvider: { id: "drd-provider" },
    camundaProvider: { id: "camunda-provider" },
    drdSimulation: { id: "drd-simulation" },
    tableSimulation: { id: "table-simulation" },
    translateModule: { id: "translate" },
    locale: "en",
    setLanguage: vi.fn((locale: string) => {
        mocks.locale = locale;
    }),
}));

vi.mock("dmn-js/lib/Modeler", () => ({
    default: class {
        options: MockModelerConfiguration;
        activeView?: DmnView;
        activeViewer?: MockViewer;
        views: DmnView[] = [];
        importResult = { warnings: [] as DmnWarning[] };
        openResult = { warnings: [] as DmnWarning[] };
        importError?: unknown;
        openError?: unknown;
        xml?: string = "<definitions />";
        managerListener?: (event: DmnViewChangedEvent) => void;
        destroy = vi.fn();

        constructor(options: MockModelerConfiguration) {
            this.options = options;
            mocks.vendors.push(this as unknown as MockVendor);
        }

        importXML = vi.fn(async () => {
            if (this.importError) throw this.importError;
            return this.importResult;
        });
        open = vi.fn(async () => {
            if (this.openError) throw this.openError;
            return this.openResult;
        });
        saveXML = vi.fn(async () => ({ xml: this.xml }));
        getActiveView = () => this.activeView;
        getActiveViewer = () => this.activeViewer;
        getViews = () => this.views;
        on = vi.fn((_event: string, listener: (event: DmnViewChangedEvent) => void) => {
            this.managerListener = listener;
        });
        off = vi.fn();
        emitViews(event = { views: this.views, activeView: this.activeView }) {
            this.managerListener?.(event);
        }
    },
}));

vi.mock("dmn-js-properties-panel", () => ({
    DmnPropertiesPanelModule: mocks.drdPanel,
    DmnPropertiesProviderModule: mocks.drdProvider,
    CamundaPropertiesProviderModule: mocks.camundaProvider,
}));

vi.mock("@emaarco/dmn-js-simulation", () => ({
    default: {
        decisionRequirementsDiagram: mocks.drdSimulation,
        decisionTable: mocks.tableSimulation,
    },
}));

vi.mock("@miragon/bpmn-modeler-browser", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@miragon/bpmn-modeler-browser")>()),
    observeCanvasSize: vi.fn((canvas: { resized(): void }, _container: Element) => {
        const dispose = vi.fn();
        mocks.resizeCanvases.push(canvas);
        mocks.resizeCallbacks.push(() => canvas.resized());
        mocks.resizeDisposers.push(dispose);
        return dispose;
    }),
}));

vi.mock("@miragon/bpmn-modeler-i18n", () => ({
    TranslateModule: mocks.translateModule,
    i18n: {
        getLocale: () => mocks.locale,
        setLanguage: mocks.setLanguage,
        translate: (text: string) => (mocks.locale === "en" ? text : `${mocks.locale}:${text}`),
    },
}));

import { NoModelerError } from "@miragon/bpmn-modeler-types";

import { DmnModeler } from "./modeler";

function createEventBus(): MockEventBus {
    let listener: (() => void) | undefined;
    return {
        on: vi.fn((_event: string, callback: () => void) => {
            listener = callback;
        }),
        off: vi.fn((_event: string, callback: () => void) => {
            if (listener === callback) listener = undefined;
        }),
        fire: () => listener?.(),
    };
}

function createViewer(services: Record<string, unknown>): MockViewer {
    return { services, get: <T>(name: string) => services[name] as T };
}

type KeyListener = (context: { keyEvent: KeyboardEvent }) => unknown;

/** A DRD viewer with a canvas, an event bus that keeps every listener, and a keyboard. */
function createDrdViewer() {
    const container = document.createElement("div");
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    const keyListeners = new Set<KeyListener>();
    let zoom = 1;
    const canvas = {
        getContainer: () => container,
        viewbox: vi.fn((box?: unknown) =>
            box
                ? undefined
                : {
                      inner: { x: 0, y: 0, width: 200, height: 100 },
                      outer: { width: 1000, height: 800 },
                  },
        ),
        zoom: vi.fn((level?: number) => {
            if (typeof level === "number") zoom = level;
            return zoom;
        }),
        focus: vi.fn(),
        isFocused: () => false,
        resized: vi.fn(),
        getRootElement: () => ({ children: [{}] }),
    };
    const eventBus = {
        on: vi.fn((event: string, listener: (event: unknown) => void) => {
            if (!listeners.has(event)) listeners.set(event, new Set());
            listeners.get(event)!.add(listener);
        }),
        off: vi.fn((event: string, listener: (event: unknown) => void) =>
            listeners.get(event)?.delete(listener),
        ),
    };
    const keyboard = {
        getBinding: () => container,
        addListener: (_priority: number, listener: KeyListener) => keyListeners.add(listener),
        removeListener: (listener: KeyListener) => keyListeners.delete(listener),
    };
    const viewer = createViewer({
        canvas,
        eventBus,
        keyboard,
        translate: (template: string) => `translated: ${template}`,
    });
    return {
        viewer,
        container,
        canvas,
        keyListeners,
        fire: (event: string, payload: unknown) =>
            listeners.get(event)?.forEach((listener) => listener(payload)),
        listenerCount: (event: string) => listeners.get(event)?.size ?? 0,
    };
}

type DebounceInputService = <Args extends unknown[]>(
    apply: (...args: Args) => void,
) => (...args: Args) => void;

// dmn-js appends a view's additionalModules after its own modules, and the last
// module that provides a service wins, so this is what the view's inputs use.
function viewDebounceInput(additionalModules: unknown[]): DebounceInputService {
    const providers = additionalModules.flatMap((module) => {
        const provider = (module as { debounceInput?: [string, unknown] }).debounceInput;
        return provider ? [provider] : [];
    });
    const [kind, service] = providers.at(-1) ?? [];
    expect(kind).toBe("value");
    return service as DebounceInputService;
}

function typeInto(debounceInput: DebounceInputService, typed: string): string[] {
    const applied: string[] = [];
    const setValue = debounceInput((value: string) => {
        applied.push(value);
    });
    setValue(typed);
    return applied;
}

const drdView: DmnView = {
    id: "Definitions_1",
    type: "drd",
    element: { id: "Definitions_1", $type: "dmn:Definitions" },
};
const tableView: DmnView = {
    id: "Decision_1",
    name: "Decision",
    type: "decisionTable",
    element: { id: "Decision_1", $type: "dmn:Decision" },
};

describe("DmnModeler", () => {
    beforeEach(() => {
        mocks.vendors.length = 0;
        mocks.resizeCanvases.length = 0;
        mocks.resizeCallbacks.length = 0;
        mocks.resizeDisposers.length = 0;
        mocks.locale = "en";
        mocks.setLanguage.mockClear();
    });

    it("composes defaults before caller modules and merges moddle extensions", () => {
        const drdModule = { id: "custom-drd" };
        const tableModule = { id: "custom-table" };
        const literalModule = { id: "custom-literal" };
        const boxedModule = { id: "custom-boxed" };
        const panel = document.createElement("aside");
        const container = document.createElement("main");

        new DmnModeler(container, {
            propertiesPanel: { parent: panel },
            additionalModules: {
                drd: [drdModule],
                decisionTable: [tableModule],
                literalExpression: [literalModule],
                boxedExpression: [boxedModule],
            },
            moddleExtensions: { camunda: { custom: true }, acme: { name: "acme" } },
        });

        const config = mocks.vendors[0].options;
        expect(config.container).toBe(container);
        expect(config.drd.propertiesPanel).toEqual({
            parent: panel,
            feelPopupContainer: container,
        });
        expect(config.drd.additionalModules).toEqual([
            mocks.translateModule,
            mocks.drdPanel,
            mocks.drdProvider,
            mocks.camundaProvider,
            PanelGroupLabelsModule,
            mocks.drdSimulation,
            SimulationShortcutModule,
            { debounceInput: ["value", expect.any(Function)] },
            NoDefinitionsBoxModule,
            { __init__: [["eventBus", "injector", expect.any(Function)]] },
            drdModule,
        ]);
        const viewEditorInputModule = {
            __init__: [["eventBus", expect.any(Function)]],
            debounceInput: ["value", expect.any(Function)],
        };
        expect(config.decisionTable.additionalModules).toEqual([
            mocks.translateModule,
            mocks.tableSimulation,
            viewEditorInputModule,
            NoViewDrdModule,
            tableModule,
        ]);
        expect(config.literalExpression.additionalModules).toEqual([
            mocks.translateModule,
            viewEditorInputModule,
            NoViewDrdModule,
            literalModule,
        ]);
        expect(config.boxedExpression.additionalModules).toEqual([
            mocks.translateModule,
            viewEditorInputModule,
            NoViewDrdModule,
            boxedModule,
        ]);
        expect(config.moddleExtensions.acme).toEqual({ name: "acme" });
        expect(config.moddleExtensions.camunda).toEqual({ custom: true });
        expect(config.common.expressionLanguages.options).toHaveLength(6);
        expect(config.common.expressionLanguages.defaults?.editor).toBe("feel");
        expect(config.common.dataTypes).toEqual([
            "string",
            "boolean",
            "integer",
            "long",
            "double",
            "date",
        ]);
        expect(config.common).toHaveProperty("keyboard");
        expect(config).not.toHaveProperty("keyboard");
    });

    it("replaces language, type, and keyboard defaults when configured", () => {
        const expressionLanguages = {
            options: [{ value: "acme", label: "ACME" }],
            defaults: { editor: "acme" },
        };
        const dataTypes = ["money"];
        new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
            expressionLanguages,
            dataTypes,
            keyboard: { bind: false },
        });

        expect(mocks.vendors[0].options.common).toEqual({
            expressionLanguages,
            dataTypes,
            keyboard: { bind: false },
            dmnSimulation: expect.objectContaining({ active: false }),
        });
    });

    it("keeps view and command-stack subscriptions isolated per instance", () => {
        const firstChanged = vi.fn();
        const secondChanged = vi.fn();
        const firstViews = vi.fn();
        const secondViews = vi.fn();
        new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
            onContentChanged: firstChanged,
            onViewChanged: firstViews,
        });
        new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
            onContentChanged: secondChanged,
            onViewChanged: secondViews,
        });

        const firstBus = createEventBus();
        const secondBus = createEventBus();
        mocks.vendors[0].activeView = drdView;
        mocks.vendors[0].activeViewer = createViewer({ eventBus: firstBus });
        mocks.vendors[1].activeView = tableView;
        mocks.vendors[1].activeViewer = createViewer({ eventBus: secondBus });
        mocks.vendors[0].emitViews();
        mocks.vendors[1].emitViews();
        firstBus.fire();

        expect(firstChanged).toHaveBeenCalledOnce();
        expect(secondChanged).not.toHaveBeenCalled();
        expect(firstViews).toHaveBeenCalledOnce();
        expect(secondViews).toHaveBeenCalledOnce();
    });

    it("deduplicates repeated view notifications and rebinds across every view transition", () => {
        const changed = vi.fn();
        const viewsChanged = vi.fn();
        new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
            onContentChanged: changed,
            onViewChanged: viewsChanged,
        });
        const vendor = mocks.vendors[0];
        const drdBus = createEventBus();
        const tableBus = createEventBus();
        const expressionBus = createEventBus();

        vendor.activeView = drdView;
        vendor.activeViewer = createViewer({ eventBus: drdBus });
        vendor.emitViews();
        vendor.emitViews();
        expect(drdBus.on).toHaveBeenCalledOnce();
        expect(viewsChanged).toHaveBeenCalledTimes(2);

        vendor.activeView = tableView;
        vendor.activeViewer = createViewer({ eventBus: tableBus });
        vendor.emitViews();
        expect(drdBus.off).toHaveBeenCalledOnce();
        tableBus.fire();

        vendor.activeView = {
            id: "Decision_2",
            type: "literalExpression",
            element: { id: "Decision_2", $type: "dmn:Decision" },
        };
        vendor.activeViewer = createViewer({ eventBus: expressionBus });
        vendor.emitViews();
        expect(tableBus.off).toHaveBeenCalledOnce();
        expressionBus.fire();

        vendor.activeView = undefined;
        vendor.activeViewer = undefined;
        vendor.emitViews({ views: [] });
        expect(expressionBus.off).toHaveBeenCalledOnce();
        expect(changed).toHaveBeenCalledTimes(2);
    });

    it("mounts the view island on the DRD canvas only, and zooms and fits from it", () => {
        new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
        });
        const vendor = mocks.vendors[0];
        const { viewer, container, canvas } = createDrdViewer();
        const island = () => container.querySelector<HTMLElement>(".view-island");
        const fitButton = () => container.querySelector<HTMLButtonElement>(".fit-viewport-button");

        vendor.activeView = drdView;
        vendor.activeViewer = viewer;
        vendor.emitViews();
        expect(island()?.getAttribute("aria-label")).toBe("translated: Zoom");
        expect(fitButton()?.getAttribute("aria-label")).toBe("translated: Fit to view");

        island()!
            .querySelector<HTMLButtonElement>(".zoom-in")!
            .dispatchEvent(new MouseEvent("click", { detail: 1 }));
        expect(canvas.zoom).toHaveBeenCalledWith(1.35, "auto");
        fitButton()!.dispatchEvent(new MouseEvent("click", { detail: 1 }));
        expect(canvas.viewbox).toHaveBeenCalledWith(
            expect.objectContaining({ width: expect.any(Number) }),
        );
        expect(canvas.focus).toHaveBeenCalledTimes(2);

        vendor.activeView = tableView;
        vendor.activeViewer = createViewer({ eventBus: createEventBus() });
        vendor.emitViews();
        expect(island()).toBeNull();
    });

    it("marks the DRD fit button while the canvas holds the keyboard", () => {
        new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
        });
        const vendor = mocks.vendors[0];
        const { viewer, container, fire } = createDrdViewer();
        const marked = () =>
            container.querySelector(".fit-viewport-button")?.hasAttribute("data-canvas-focused") ??
            false;

        vendor.activeView = drdView;
        vendor.activeViewer = viewer;
        vendor.emitViews();
        expect(marked()).toBe(false);

        fire("canvas.focus.changed", { focused: true });
        expect(marked()).toBe(true);
    });

    it("zooms the DRD by key through its keyboard, and lets go of every listener with the view", () => {
        new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
        });
        const vendor = mocks.vendors[0];
        const drd = createDrdViewer();
        const showDrd = () => {
            vendor.activeView = drdView;
            vendor.activeViewer = drd.viewer;
            vendor.emitViews();
        };
        const showTable = () => {
            vendor.activeView = tableView;
            vendor.activeViewer = createViewer({ eventBus: createEventBus() });
            vendor.emitViews();
        };

        for (let round = 0; round < 3; round++) {
            showDrd();
            showTable();
        }
        showDrd();

        expect(drd.listenerCount("canvas.focus.changed")).toBe(1);
        expect(drd.keyListeners.size).toBe(1);
        const [keyListener] = drd.keyListeners;
        keyListener({
            keyEvent: new KeyboardEvent("keydown", { key: "-", code: "Minus", ctrlKey: true }),
        });
        expect(drd.canvas.zoom).toHaveBeenCalledWith(0.74, "auto");
    });

    it("resizes the current canvas and only focuses a DRD canvas", () => {
        const handle = new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
        });
        const vendor = mocks.vendors[0];
        const canvas = { resized: vi.fn(), focus: vi.fn(), isFocused: vi.fn(() => true) };
        vendor.activeView = drdView;
        vendor.activeViewer = createViewer({ canvas });

        mocks.resizeCallbacks[0]();
        handle.focusCanvas();
        expect(canvas.resized).toHaveBeenCalledOnce();
        expect(canvas.focus).toHaveBeenCalledOnce();
        expect(handle.isCanvasFocused()).toBe(true);

        vendor.activeView = tableView;
        handle.focusCanvas();
        expect(canvas.focus).toHaveBeenCalledOnce();
        expect(handle.isCanvasFocused()).toBe(false);
    });

    it("returns views, opens them, exports formatted XML, and reports non-fatal warnings", async () => {
        const warning = { message: "Recovered", error: { message: "detail", stack: "stack" } };
        const onWarning = vi.fn();
        const handle = new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
            onWarning,
        });
        const vendor = mocks.vendors[0];
        vendor.views = [drdView, tableView];
        vendor.activeView = tableView;
        vendor.activeViewer = createViewer({ custom: { value: 1 } });
        vendor.importResult = { warnings: [warning] };
        vendor.openResult = { warnings: [{ message: "Open warning" }] };
        vendor.xml = "<formatted />";

        await expect(handle.loadDiagram("<xml />")).resolves.toEqual({ warnings: [warning] });
        await expect(handle.openView(tableView)).resolves.toEqual({
            warnings: [{ message: "Open warning" }],
        });
        await expect(handle.exportDiagram()).resolves.toBe("<formatted />");
        expect(vendor.saveXML).toHaveBeenCalledWith({ format: true });
        expect(handle.getViews()).toEqual([drdView, tableView]);
        expect(handle.getActiveView()).toBe(tableView);
        expect(handle.isDrdViewActive()).toBe(false);
        expect(handle.getService("custom")).toEqual({ value: 1 });
        expect(onWarning).toHaveBeenNthCalledWith(1, "Recovered\ndetail\nstack");
        expect(onWarning).toHaveBeenNthCalledWith(2, "Open warning");
    });

    it("preserves import/open failures and warning details without assuming nested errors", async () => {
        const handle = new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
        });
        const vendor = mocks.vendors[0];
        const importError = Object.assign(new Error("invalid XML"), {
            warnings: [{ message: "plain warning" }],
        });
        vendor.importError = importError;

        await expect(handle.loadDiagram("broken")).rejects.toMatchObject({
            message: "Unable to import DMN: invalid XML\nplain warning",
            cause: importError,
        });

        const openError = new Error("cannot render");
        vendor.openError = openError;
        await expect(handle.openView(tableView)).rejects.toMatchObject({
            message: "Unable to open DMN view <Decision_1>: cannot render",
            cause: openError,
        });

        vendor.xml = undefined;
        await expect(handle.exportDiagram()).rejects.toThrow(
            "Failed to save changes made to the diagram!",
        );
        const saveError = new Error("serialization failed");
        vendor.saveXML.mockRejectedValueOnce(saveError);
        await expect(handle.exportDiagram()).rejects.toBe(saveError);

        vendor.activeViewer = undefined;
        expect(() => handle.getService("canvas")).toThrow("No active DMN view is available");
    });

    it("re-opens the active view when a locale switch resolves to a new locale", async () => {
        const handle = new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
        });
        const vendor = mocks.vendors[0];
        vendor.activeView = tableView;
        vendor.activeViewer = createViewer({});

        await handle.setLocale("de");

        expect(mocks.setLanguage).toHaveBeenCalledWith("de");
        expect(vendor.open).toHaveBeenCalledWith(tableView);
    });

    it("does not re-open when the resolved locale is unchanged", async () => {
        mocks.locale = "de";
        const handle = new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
        });
        const vendor = mocks.vendors[0];
        vendor.activeView = tableView;
        vendor.activeViewer = createViewer({});

        await handle.setLocale("de");

        expect(mocks.setLanguage).toHaveBeenCalledWith("de");
        expect(vendor.open).not.toHaveBeenCalled();
    });

    it("does not re-open when no view is active", async () => {
        const handle = new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
        });
        const vendor = mocks.vendors[0];
        vendor.activeView = undefined;

        await handle.setLocale("de");

        expect(vendor.open).not.toHaveBeenCalled();
    });

    it("preserves the DRD viewbox across a locale re-open", async () => {
        const handle = new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
        });
        const vendor = mocks.vendors[0];
        const box = { x: 1, y: 2, width: 3, height: 4 };
        const viewbox = vi.fn((next?: unknown) => (next ? undefined : box));
        vendor.activeView = drdView;
        vendor.activeViewer = createViewer({ canvas: { resized: vi.fn(), viewbox } });

        await handle.setLocale("de");

        expect(vendor.open).toHaveBeenCalledWith(drdView);
        expect(viewbox).toHaveBeenNthCalledWith(1);
        expect(viewbox).toHaveBeenLastCalledWith(box);
    });

    it("rejects setLocale after destroy", async () => {
        const handle = new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
        });
        handle.destroy();
        await expect(handle.setLocale("de")).rejects.toThrow(NoModelerError);
    });

    it("scopes data-dmn-theme to the container and panel parent and ignores setTheme once destroyed", () => {
        const container = document.createElement("main");
        const panel = document.createElement("aside");
        const handle = new DmnModeler(container, { propertiesPanel: { parent: panel } });

        handle.setTheme("dark");
        expect(container.getAttribute("data-dmn-theme")).toBe("dark");
        expect(panel.getAttribute("data-dmn-theme")).toBe("dark");

        handle.destroy();
        expect(container.hasAttribute("data-dmn-theme")).toBe(false);
        expect(panel.hasAttribute("data-dmn-theme")).toBe(false);

        handle.setTheme("light");
        handle.setTheme("automatic");
        expect(container.hasAttribute("data-dmn-theme")).toBe(false);
        expect(panel.hasAttribute("data-dmn-theme")).toBe(false);
    });

    it("scopes data-dmn-contrast to the container and panel parent and clears it on destroy", () => {
        const container = document.createElement("main");
        const panel = document.createElement("aside");
        const handle = new DmnModeler(container, { propertiesPanel: { parent: panel } });

        handle.setContrast("high");
        const marked = [container, panel].map((root) => root.getAttribute("data-dmn-contrast"));
        handle.setContrast("normal");
        const cleared = [container, panel].map((root) => root.hasAttribute("data-dmn-contrast"));
        handle.setContrast("high");
        handle.destroy();
        handle.setContrast("high");

        expect(marked).toEqual(["high", "high"]);
        expect(cleared).toEqual([false, false]);
        expect(container.hasAttribute("data-dmn-contrast")).toBe(false);
        expect(panel.hasAttribute("data-dmn-contrast")).toBe(false);
    });

    describe("properties-panel input that still waits in its debounce", () => {
        const createModeler = () =>
            new DmnModeler(document.createElement("main"), {
                propertiesPanel: { parent: document.createElement("aside") },
            });
        const drdDebounceInput = (vendor: MockVendor) =>
            viewDebounceInput(vendor.options.drd.additionalModules);

        afterEach(() => {
            vi.useRealTimers();
        });

        it("is reported and applied by the handle", () => {
            const handle = createModeler();
            const applied = typeInto(drdDebounceInput(mocks.vendors[0]), "Approve invoice");

            expect(handle.hasPendingInput()).toBe(true);
            handle.flushPendingInput();

            expect(applied).toEqual(["Approve invoice"]);
            expect(handle.hasPendingInput()).toBe(false);
        });

        it("keeps the properties panel's 600 ms input delay", () => {
            vi.useFakeTimers();
            const handle = createModeler();
            const applied = typeInto(drdDebounceInput(mocks.vendors[0]), "Approve invoice");

            vi.advanceTimersByTime(599);
            expect(applied).toEqual([]);

            vi.advanceTimersByTime(1);
            expect(applied).toEqual(["Approve invoice"]);
            expect(handle.hasPendingInput()).toBe(false);
        });

        it("stays with the modeler it was typed into", () => {
            const first = createModeler();
            const second = createModeler();
            const applied = typeInto(drdDebounceInput(mocks.vendors[0]), "Approve invoice");

            second.flushPendingInput();

            expect(applied).toEqual([]);
            expect(first.hasPendingInput()).toBe(true);
            expect(second.hasPendingInput()).toBe(false);
        });

        it("applies the view editors' input when the panel's input fails", () => {
            const handle = createModeler();
            const vendor = mocks.vendors[0];
            const panelFailure = new Error("the panel's element was removed");
            drdDebounceInput(vendor)(() => {
                throw panelFailure;
            })();
            const applied = typeInto(
                viewDebounceInput(vendor.options.decisionTable.additionalModules),
                "Checks the amount",
            );

            expect(() => handle.flushPendingInput()).toThrow(panelFailure);
            expect(applied).toEqual(["Checks the amount"]);
            expect(handle.hasPendingInput()).toBe(false);
        });

        it("is neither reported nor applied once the modeler is destroyed", () => {
            const handle = createModeler();
            const applied = typeInto(drdDebounceInput(mocks.vendors[0]), "Approve invoice");

            handle.destroy();
            handle.flushPendingInput();

            expect(handle.hasPendingInput()).toBe(false);
            expect(applied).toEqual([]);
        });
    });

    describe("the simulation", () => {
        type Listener = (event: { active?: boolean; available?: boolean }) => void;

        function simulatingViewer({ available = true } = {}) {
            const listeners: Array<[string, Listener]> = [];
            const eventBus = {
                on: vi.fn((event: string, listener: Listener) => listeners.push([event, listener])),
                off: vi.fn(),
            };
            const dmnSimulation = {
                toggle: vi.fn(),
                isActive: () => false,
                isAvailable: () => available,
            };
            return createViewer({ eventBus, dmnSimulation });
        }

        const island = (container: HTMLElement) =>
            container.querySelector<HTMLElement>(".modeler-canvas-corner > .simulate-island");

        it("starts off and renders into the island's bar in the DRD and the decision tables", () => {
            const container = document.createElement("main");
            new DmnModeler(container, {
                propertiesPanel: { parent: document.createElement("aside") },
            });
            const simulation = mocks.vendors[0].options.common.dmnSimulation!;
            const bar = container.querySelector(".simulate-island .dmn-simulation-bar");

            expect(simulation).toMatchObject({
                active: false,
                layout: "inline",
                evaluateOn: "input",
            });
            expect(bar).not.toBeNull();
            expect(simulation.container("drd")).toBe(bar);
            expect(simulation.container("decisionTable")).toBe(bar);
            expect(simulation.container("literalExpression")).toBeNull();
        });

        it("keeps one corner in the client's container, marked with the open view", async () => {
            const container = document.createElement("main");
            document.body.append(container);
            const handle = new DmnModeler(container, {
                propertiesPanel: { parent: document.createElement("aside") },
            });
            const vendor = mocks.vendors[0];
            const corner = () => container.querySelectorAll(":scope > .modeler-canvas-corner");

            vendor.activeView = drdView;
            vendor.activeViewer = simulatingViewer();
            await handle.loadDiagram("<definitions />");
            expect(corner()).toHaveLength(1);
            expect((corner()[0] as HTMLElement).dataset.view).toBe("drd");
            expect(island(container)!.hidden).toBe(false);

            vendor.activeView = tableView;
            vendor.activeViewer = simulatingViewer();
            await handle.openView(tableView);
            expect((corner()[0] as HTMLElement).dataset.view).toBe("decisionTable");

            vendor.activeView = { ...tableView, type: "literalExpression" };
            vendor.activeViewer = createViewer({ eventBus: createEventBus() });
            await handle.openView(vendor.activeView);
            expect(island(container)!.hidden).toBe(true);

            handle.destroy();
            expect(corner()).toHaveLength(0);
            container.remove();
        });

        it("hides Simulate in a DRD the library cannot simulate", async () => {
            const container = document.createElement("main");
            const handle = new DmnModeler(container, {
                propertiesPanel: { parent: document.createElement("aside") },
            });
            const vendor = mocks.vendors[0];
            vendor.activeView = drdView;
            vendor.activeViewer = simulatingViewer({ available: false });

            await handle.loadDiagram("<definitions />");

            expect(island(container)!.hidden).toBe(true);
        });

        it("positions a static container for the corner while it lives, and leaves a positioned one", () => {
            const staticContainer = document.createElement("main");
            const positioned = document.createElement("main");
            positioned.style.position = "absolute";
            document.body.append(staticContainer, positioned);
            const options = { propertiesPanel: { parent: document.createElement("aside") } };

            const first = new DmnModeler(staticContainer, options);
            const second = new DmnModeler(positioned, options);
            expect(staticContainer.style.position).toBe("relative");
            expect(positioned.style.position).toBe("absolute");

            first.destroy();
            second.destroy();
            expect(staticContainer.style.position).toBe("");
            expect(positioned.style.position).toBe("absolute");
            staticContainer.remove();
            positioned.remove();
        });

        it("decides on the position only once the container is in the page", async () => {
            const sheet = document.createElement("style");
            sheet.textContent = ".placed-by-host { position: absolute; }";
            document.head.append(sheet);
            const hosted = document.createElement("main");
            hosted.className = "placed-by-host";
            const plain = document.createElement("main");
            const options = { propertiesPanel: { parent: document.createElement("aside") } };
            const handles = [new DmnModeler(hosted, options), new DmnModeler(plain, options)];
            expect([hosted.style.position, plain.style.position]).toEqual(["", ""]);

            document.body.append(hosted, plain);
            for (const [index, handle] of handles.entries()) {
                mocks.vendors[index].activeView = tableView;
                mocks.vendors[index].activeViewer = simulatingViewer();
                await handle.loadDiagram("<definitions />");
            }

            expect([hosted.style.position, plain.style.position]).toEqual(["", "relative"]);
            handles.forEach((handle) => handle.destroy());
            expect(plain.style.position).toBe("");
            hosted.remove();
            plain.remove();
            sheet.remove();
        });

        it("keeps Simulate while dmn-js clears its views to read a file again", async () => {
            const container = document.createElement("main");
            const handle = new DmnModeler(container, {
                propertiesPanel: { parent: document.createElement("aside") },
            });
            const vendor = mocks.vendors[0];
            const table = simulatingViewer();
            vendor.activeView = tableView;
            vendor.activeViewer = table;
            await handle.loadDiagram("<definitions />");
            let hiddenWhileReading: boolean | undefined;
            vendor.importXML.mockImplementationOnce(async () => {
                vendor.activeView = undefined;
                vendor.activeViewer = undefined;
                vendor.emitViews({ views: [] });
                hiddenWhileReading = island(container)!.hidden === true;
                vendor.activeView = tableView;
                vendor.activeViewer = table;
                return vendor.importResult;
            });

            await handle.loadDiagram("<definitions />");

            expect([hiddenWhileReading, island(container)!.hidden]).toEqual([false, false]);
            expect(
                container.querySelector<HTMLElement>(".modeler-canvas-corner")!.dataset.view,
            ).toBe("decisionTable");
        });

        it("relabels Simulate in a new language", async () => {
            const container = document.createElement("main");
            const handle = new DmnModeler(container, {
                propertiesPanel: { parent: document.createElement("aside") },
            });
            const vendor = mocks.vendors[0];
            vendor.activeView = tableView;
            vendor.activeViewer = simulatingViewer();

            await handle.setLocale("de");

            expect(container.querySelector(".simulate-start")?.textContent).toBe("de:Simulate");
        });
    });

    it("destroys exactly once, detaches listeners, and rejects later operations", async () => {
        const changed = vi.fn();
        const handle = new DmnModeler(document.createElement("main"), {
            propertiesPanel: { parent: document.createElement("aside") },
            onContentChanged: changed,
        });
        const vendor = mocks.vendors[0];
        const bus = createEventBus();
        vendor.activeView = drdView;
        vendor.activeViewer = createViewer({ eventBus: bus });
        vendor.emitViews();

        handle.destroy();
        handle.destroy();
        bus.fire();
        vendor.emitViews();
        mocks.resizeCallbacks[0]();

        expect(vendor.off).toHaveBeenCalledOnce();
        expect(bus.off).toHaveBeenCalledOnce();
        expect(mocks.resizeDisposers[0]).toHaveBeenCalledOnce();
        expect(vendor.destroy).toHaveBeenCalledOnce();
        expect(changed).not.toHaveBeenCalled();
        expect(() => handle.getViews()).toThrow(NoModelerError);
        await expect(handle.loadDiagram("<xml />")).rejects.toThrow(NoModelerError);
    });
});
