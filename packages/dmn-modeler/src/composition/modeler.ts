import VendorDmnModeler from "dmn-js/lib/Modeler";
import {
    CamundaPropertiesProviderModule,
    DmnPropertiesPanelModule,
    DmnPropertiesProviderModule,
} from "dmn-js-properties-panel";
import DmnSimulationModule from "@emaarco/dmn-js-simulation";
import camundaModdleDescriptor from "camunda-dmn-moddle/resources/camunda.json";

import {
    createFlushableDebounceInput,
    DisposableStore,
    type FlushableDebounceInput,
    MutableDisposable,
    NoModelerError,
    type Translate,
} from "@miragon/bpmn-modeler-types";
import {
    cancelPendingTooltip,
    CanvasCorner,
    holdUneditedPanelBlur,
    type HoverTooltip,
    observeCanvasSize,
    registerCornerTooltips,
    type ResizableCanvas,
    ThemeController,
    type ViewCanvas,
    ViewCorner,
    type ViewEventBus,
    type ZoomKeyboard,
} from "@miragon/bpmn-modeler-browser";
import { i18n, TranslateModule, type SupportedLocale } from "@miragon/bpmn-modeler-i18n";

import {
    DEFAULT_DATA_TYPES,
    DEFAULT_EXPRESSION_LANGUAGES,
    PROPERTIES_PANEL_INPUT_DEBOUNCE_MS,
    CONTRAST_ATTRIBUTE,
    THEME_ATTRIBUTE,
    VIEW_EDITOR_INPUT_DEBOUNCE_MS,
} from "../modeler/domain/modelerDefaults";
import {
    type DmnWarning,
    enhanceOperationError,
    formatWarning,
    inputFlushWarning,
    searchPadWarning,
} from "../modeler/domain/operationErrors";
import type {
    DmnModelerOptions,
    DmnOperationResult,
    DmnContrastMode,
    DmnThemeMode,
    DmnView,
    DmnViewChangedEvent,
} from "../modeler/port/publicApi";
import { NoDefinitionsBoxModule, NoViewDrdModule } from "../viewDrd/adapter/in/vendorChrome";
import { ViewDrdButton } from "../viewDrd/adapter/in/viewDrdButton";
import { drdLinkOf, type DrdLink } from "../viewDrd/domain/drdLink";
import { PanelGroupLabelsModule } from "../propertiesPanel/adapter/in/panelGroupLabels";
import {
    DECISION_TABLE_CLEAR_EVENT,
    flushInputBeforeClearModule,
    VIEWER_CLEAR_EVENT,
    type ViewClearEvent,
} from "../viewEditorInput/adapter/in/flushInputBeforeClear";
import { searchPadAcrossImportModule } from "../searchPad/adapter/in/searchPadAcrossImport";
import { DmnSimulateIsland } from "../simulation/adapter/in/simulateIsland";
import { SimulationShortcutModule } from "../simulation/adapter/in/simulationShortcut";
import { followIslandSize } from "../simulation/adapter/in/islandRoom";

// The label every canvas corner of the modelers carries.
const CORNER_LABEL = "Canvas tools";
// The library simulates DRDs and decision tables only.
const SIMULATED_VIEWS = new Set(["drd", "decisionTable"]);

interface ElementRegistry {
    get(id: string): unknown;
}

interface Selection {
    select(element: unknown): void;
}

interface EventBus {
    on(event: string, callback: () => void): void;
    off(event: string, callback: () => void): void;
}

interface ActiveViewer {
    get<T = unknown>(name: string, strict?: boolean): T;
}

interface FocusableCanvas extends ResizableCanvas {
    focus(): void;
    isFocused(): boolean;
}

interface Viewbox {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface ViewboxCanvas extends ResizableCanvas {
    viewbox(): Viewbox;
    viewbox(box: Viewbox): void;
}

/** @internal */
export class DmnModeler {
    private readonly modeler: VendorDmnModeler;
    private readonly store = new DisposableStore();
    private readonly canvasOverlays = new MutableDisposable();
    private cornerPositioned = false;
    private importing = false;
    private readonly commandStackBinding = new MutableDisposable();
    // Held here rather than read from the active viewer, so the handle sees the
    // input of every view, not only the open one.
    private readonly propertiesPanelInput = createFlushableDebounceInput(
        PROPERTIES_PANEL_INPUT_DEBOUNCE_MS,
    );
    private readonly viewEditorInput = createFlushableDebounceInput(VIEW_EDITOR_INPUT_DEBOUNCE_MS);
    private activeEventBus?: EventBus;
    private themeController?: ThemeController;
    private readonly viewDrd = new ViewDrdButton<DrdLink<DmnView>>(
        (link) => void this.leadBackToDrd(link),
    );
    // One corner on the client's element serves every view: the decision table has no canvas of
    // its own and scrolls, and the library renders only the shown view into the shared bar.
    private readonly corner = CanvasCorner.create({
        corner: "bottom-left",
        label: i18n.translate(CORNER_LABEL),
    });
    private readonly simulateIsland = new DmnSimulateIsland((text) => i18n.translate(text));
    private readonly viewersWithTooltips = new WeakSet<object>();

    constructor(
        private readonly container: HTMLElement,
        private readonly options: DmnModelerOptions,
    ) {
        const additionalModules = options.additionalModules ?? {};

        this.modeler = new VendorDmnModeler({
            container,
            // dmn-js drops common.additionalModules, so each view needs TranslateModule.
            drd: {
                propertiesPanel: {
                    ...options.propertiesPanel,
                    // The default document.body mount lies outside this instance’s theme scope.
                    feelPopupContainer: container,
                },
                additionalModules: [
                    TranslateModule,
                    DmnPropertiesPanelModule,
                    DmnPropertiesProviderModule,
                    CamundaPropertiesProviderModule,
                    PanelGroupLabelsModule,
                    DmnSimulationModule.decisionRequirementsDiagram,
                    SimulationShortcutModule,
                    // After the panel, so its `debounceInput` is the flushable one.
                    debounceInputModule(this.propertiesPanelInput),
                    NoDefinitionsBoxModule,
                    searchPadAcrossImportModule((error) =>
                        this.reportWarnings([searchPadWarning(error)]),
                    ),
                    ...(additionalModules.drd ?? []),
                ],
            },
            // dmn-js adds a view's own modules first, so these replace its `debounceInput`.
            decisionTable: {
                additionalModules: [
                    TranslateModule,
                    DmnSimulationModule.decisionTable,
                    this.viewEditorInputModule(DECISION_TABLE_CLEAR_EVENT),
                    NoViewDrdModule,
                    ...(additionalModules.decisionTable ?? []),
                ],
            },
            literalExpression: {
                additionalModules: [
                    TranslateModule,
                    this.viewEditorInputModule(VIEWER_CLEAR_EVENT),
                    NoViewDrdModule,
                    ...(additionalModules.literalExpression ?? []),
                ],
            },
            boxedExpression: {
                additionalModules: [
                    TranslateModule,
                    this.viewEditorInputModule(VIEWER_CLEAR_EVENT),
                    NoViewDrdModule,
                    ...(additionalModules.boxedExpression ?? []),
                ],
            },
            common: {
                expressionLanguages: options.expressionLanguages ?? DEFAULT_EXPRESSION_LANGUAGES,
                dataTypes: options.dataTypes ?? DEFAULT_DATA_TYPES,
                keyboard: options.keyboard,
                dmnSimulation: {
                    active: false,
                    container: (view: string) =>
                        SIMULATED_VIEWS.has(view) ? this.simulateIsland.bar : null,
                    layout: "inline",
                    evaluateOn: "input",
                },
            },
            moddleExtensions: {
                camunda: camundaModdleDescriptor,
                ...options.moddleExtensions,
            },
        });

        this.store.add(holdUneditedPanelBlur());
        this.store.add(() => this.modeler.destroy());
        this.store.add(() => this.viewDrd.hide());
        this.corner.add(this.simulateIsland.element, 0);
        this.corner.attach(container);
        this.store.add(
            followIslandSize(this.corner.element, {
                property: "--modeler-bottom-left-height",
                dimension: "height",
                on: container,
            }),
        );
        this.positionCornerOnceInPage();
        this.store.add(
            () => this.corner.dispose(),
            () => this.simulateIsland.dispose(),
            () => cancelPendingTooltip(this.corner.element),
        );
        this.modeler.on("views.changed", this.handleViewsChanged);
        this.store.add(() => this.modeler.off("views.changed", this.handleViewsChanged));
        this.store.add(
            observeCanvasSize(
                {
                    resized: () => {
                        if (!this.store.isDisposed) {
                            this.getActiveCanvas()?.resized();
                        }
                    },
                },
                container,
            ),
        );
        this.store.add(
            () => {
                this.commandStackBinding.dispose();
                this.activeEventBus = undefined;
            },
            () => this.canvasOverlays.dispose(),
        );
    }

    async loadDiagram(xml: string): Promise<DmnOperationResult> {
        this.assertLive();
        try {
            this.importing = true;
            const result = await this.simulateIsland
                .keepFocusAcross(() => this.modeler.importXML(xml))
                .finally(() => {
                    this.importing = false;
                });
            this.bindActiveViewer();
            this.reportWarnings(result.warnings);
            return result;
        } catch (error) {
            throw enhanceOperationError("Unable to import DMN", error);
        }
    }

    async exportDiagram(): Promise<string> {
        this.assertLive();
        const result = await this.modeler.saveXML({ format: true });
        if (result.xml) {
            return result.xml;
        }
        throw new Error("Failed to save changes made to the diagram!");
    }

    getActiveView(): DmnView | undefined {
        this.assertLive();
        return this.modeler.getActiveView();
    }

    getViews(): DmnView[] {
        this.assertLive();
        return this.modeler.getViews();
    }

    async openView(view: DmnView): Promise<DmnOperationResult> {
        this.assertLive();
        try {
            const result = await this.modeler.open(view);
            this.bindActiveViewer();
            this.reportWarnings(result.warnings);
            return result;
        } catch (error) {
            throw enhanceOperationError(`Unable to open DMN view <${view.id}>`, error);
        }
    }

    isDrdViewActive(): boolean {
        this.assertLive();
        return this.modeler.getActiveView()?.type === "drd";
    }

    focusCanvas(): void {
        this.assertLive();
        this.getActiveFocusableCanvas()?.focus();
    }

    isCanvasFocused(): boolean {
        this.assertLive();
        return this.getActiveFocusableCanvas()?.isFocused() ?? false;
    }

    async setLocale(locale: string): Promise<void> {
        this.assertLive();
        const localeBefore = i18n.getLocale();
        i18n.setLanguage(locale as SupportedLocale);
        // Compare resolved locales: unknown codes fall back to "en".
        if (i18n.getLocale() === localeBefore) {
            return;
        }
        this.corner.element.setAttribute("aria-label", i18n.translate(CORNER_LABEL));
        this.simulateIsland.relabel((text) => i18n.translate(text));
        const activeView = this.modeler.getActiveView();
        if (!activeView) {
            return;
        }
        // Reopening resets the DRD viewbox; preserve it to avoid moving the diagram.
        const viewbox = this.isDrdViewActive()
            ? this.getActiveViewboxCanvas()?.viewbox()
            : undefined;
        await this.openView(activeView);
        if (viewbox) {
            this.getActiveViewboxCanvas()?.viewbox(viewbox);
        }
    }

    setTheme(theme: DmnThemeMode): void {
        this.liveThemeController()?.setMode(theme);
    }

    setContrast(contrast: DmnContrastMode): void {
        this.liveThemeController()?.setContrast(contrast);
    }

    private liveThemeController(): ThemeController | undefined {
        if (this.store.isDisposed) {
            return undefined;
        }
        if (!this.themeController) {
            const controller = new ThemeController(
                [this.container, this.options.propertiesPanel.parent],
                THEME_ATTRIBUTE,
                CONTRAST_ATTRIBUTE,
            );
            this.themeController = controller;
            this.store.add(() => controller.dispose());
        }
        return this.themeController;
    }

    getService<T = unknown>(name: string): T {
        this.assertLive();
        const viewer = this.getActiveViewer();
        if (!viewer) {
            throw new Error("No active DMN view is available");
        }
        return viewer.get<T>(name);
    }

    /** @see DmnPendingInputHandle.hasPendingInput */
    hasPendingInput(): boolean {
        return (
            !this.store.isDisposed &&
            (this.propertiesPanelInput.hasPending() || this.viewEditorInput.hasPending())
        );
    }

    /** @see DmnPendingInputHandle.flushPendingInput */
    flushPendingInput(): void {
        if (this.store.isDisposed) {
            return;
        }
        try {
            this.propertiesPanelInput.flush();
        } finally {
            this.viewEditorInput.flush();
        }
    }

    destroy(): void {
        this.store.dispose();
    }

    private viewEditorInputModule(clearEvent: ViewClearEvent) {
        return {
            ...debounceInputModule(this.viewEditorInput),
            ...flushInputBeforeClearModule(this.viewEditorInput, clearEvent, (error) =>
                this.reportWarnings([inputFlushWarning(error)]),
            ),
        };
    }

    private readonly handleViewsChanged = (event: DmnViewChangedEvent): void => {
        if (this.store.isDisposed) {
            return;
        }

        this.bindActiveViewer();
        this.syncViewDrd(event);
        this.options.onViewChanged?.(event);
    };

    private syncViewDrd({ views, activeView }: DmnViewChangedEvent): void {
        const link = drdLinkOf(views, activeView);
        const viewer = this.getActiveViewer();
        if (!link || !viewer) {
            this.viewDrd.hide();
            return;
        }
        this.viewDrd.show(link, this.container, viewer.get<Translate>("translate"));
    }

    private async leadBackToDrd({ drd, elementId }: DrdLink<DmnView>): Promise<void> {
        try {
            this.flushPendingInput();
            await this.openView(drd);
            if (this.store.isDisposed) {
                return;
            }
            this.selectInDrd(elementId);
            this.focusCanvas();
        } catch (error) {
            if (!this.store.isDisposed) {
                this.options.onWarning?.(error instanceof Error ? error.message : String(error));
            }
        }
    }

    // A decision without a shape in the DRD stays unselected.
    private selectInDrd(id: string): void {
        const viewer = this.getActiveViewer();
        const shape = viewer?.get<ElementRegistry>("elementRegistry").get(id);
        if (shape) {
            viewer?.get<Selection>("selection").select(shape);
        }
    }

    private bindActiveViewer(): void {
        if (this.store.isDisposed) {
            return;
        }
        const eventBus = this.getActiveViewer()?.get<EventBus>("eventBus");
        if (eventBus !== this.activeEventBus) {
            this.activeEventBus = eventBus;
            eventBus?.on("commandStack.changed", this.handleContentChanged);
            this.commandStackBinding.set(
                eventBus && (() => eventBus.off("commandStack.changed", this.handleContentChanged)),
            );
            this.syncCanvasOverlays();
            this.bindSimulation();
        }
    }

    private positionCornerOnceInPage(): void {
        if (!this.cornerPositioned && this.container.isConnected) {
            this.cornerPositioned = true;
            this.store.add(positionForTheCorner(this.container));
        }
    }

    private bindSimulation(): void {
        this.positionCornerOnceInPage();
        // dmn-js clears its views before it reads a file again; keep the row the user types in.
        if (this.importing && !this.getActiveViewer()) {
            return;
        }
        const viewType = this.modeler.getActiveView()?.type;
        const viewer = this.getActiveViewer();
        this.corner.element.dataset.view = viewType ?? "";
        const isDrd = viewType === "drd";
        const canvas = isDrd ? viewer?.get<FocusableCanvas>("canvas", false) : undefined;
        this.simulateIsland.bind({
            viewer,
            shortcut: isDrd && this.options.keyboard?.bind !== false,
            focusCanvas: canvas && (() => canvas.focus()),
        });
        const hoverTooltip = isDrd ? viewer?.get<HoverTooltip>("hoverTooltip", false) : undefined;
        if (viewer && hoverTooltip && !this.viewersWithTooltips.has(viewer)) {
            this.viewersWithTooltips.add(viewer);
            registerCornerTooltips(hoverTooltip, this.corner.element);
        }
    }

    // Only the DRD view has a diagram-js canvas to zoom, fit and focus.
    private syncCanvasOverlays(): void {
        this.canvasOverlays.set(undefined);

        if (this.modeler.getActiveView()?.type !== "drd") {
            return;
        }
        const viewCorner = DmnModeler.mountDrdViewCorner(this.getActiveViewer());
        if (!viewCorner) {
            return;
        }
        const stopFollowing = followIslandSize(viewCorner.island.element, {
            property: "--modeler-view-island-width",
            dimension: "width",
            on: this.corner.element,
        });
        this.canvasOverlays.set(() => {
            stopFollowing();
            viewCorner.dispose();
        });
    }

    /** The DRD's view island; the DRD showed its diagram before the corner was built, so it reads the view. */
    private static mountDrdViewCorner(viewer: ActiveViewer | undefined): ViewCorner | undefined {
        const canvas = viewer?.get<ViewCanvas>("canvas", false);
        const translate = viewer?.get<Translate>("translate", false);
        const eventBus = viewer?.get<ViewEventBus>("eventBus", false);
        if (!viewer || !canvas || !translate || !eventBus) {
            return undefined;
        }
        const viewCorner = ViewCorner.create({
            canvas,
            eventBus,
            translate,
            keyboard: viewer.get<ZoomKeyboard>("keyboard", false),
            hoverTooltip: viewer.get<HoverTooltip>("hoverTooltip", false),
        });
        viewCorner.attach();
        viewCorner.syncView();
        return viewCorner;
    }

    private readonly handleContentChanged = (): void => {
        if (!this.store.isDisposed) {
            this.options.onContentChanged?.();
        }
    };

    private reportWarnings(warnings: DmnWarning[]): void {
        if (this.store.isDisposed) {
            return;
        }
        for (const warning of warnings) {
            this.options.onWarning?.(formatWarning(warning));
        }
    }

    private getActiveViewer(): ActiveViewer | undefined {
        return this.modeler.getActiveViewer();
    }

    private getActiveCanvas(): ResizableCanvas | undefined {
        return this.getActiveViewer()?.get<ResizableCanvas>("canvas", false);
    }

    private getActiveViewboxCanvas(): ViewboxCanvas | undefined {
        return this.getActiveViewer()?.get<ViewboxCanvas>("canvas", false);
    }

    private getActiveFocusableCanvas(): FocusableCanvas | undefined {
        if (this.modeler.getActiveView()?.type !== "drd") {
            return undefined;
        }
        return this.getActiveViewer()?.get<FocusableCanvas>("canvas", false);
    }

    private assertLive(): void {
        if (this.store.isDisposed) {
            throw new NoModelerError();
        }
    }
}

function debounceInputModule(debounceInput: FlushableDebounceInput) {
    return { debounceInput: ["value", debounceInput] };
}

// The corner is absolutely placed in the client's element; a static one gets a position while the
// modeler lives. Read once the element is in the page, where its computed position is the host's.
// Inline, because a theme-scoped rule would land on :root in the legacy sheets.
function positionForTheCorner(container: HTMLElement): () => void {
    if (getComputedStyle(container).position !== "static") {
        return () => undefined;
    }
    container.style.position = "relative";
    return () => container.style.removeProperty("position");
}
