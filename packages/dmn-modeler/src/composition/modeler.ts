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
    fitCanvasToContent,
    type FittableCanvas,
    installFitViewportButton,
    observeCanvasSize,
    type ResizableCanvas,
    ThemeController,
} from "@miragon/bpmn-modeler-browser";
import { i18n, TranslateModule, type SupportedLocale } from "@miragon/bpmn-modeler-i18n";

import {
    DEFAULT_DATA_TYPES,
    DEFAULT_EXPRESSION_LANGUAGES,
    PROPERTIES_PANEL_INPUT_DEBOUNCE_MS,
    THEME_ATTRIBUTE,
    VIEW_EDITOR_INPUT_DEBOUNCE_MS,
} from "../modeler/domain/modelerDefaults";
import {
    type DmnWarning,
    enhanceOperationError,
    formatWarning,
} from "../modeler/domain/operationErrors";
import type {
    DmnModelerOptions,
    DmnOperationResult,
    DmnThemeMode,
    DmnView,
    DmnViewChangedEvent,
} from "../modeler/port/publicApi";
import { PanelGroupLabelsModule } from "../propertiesPanel/adapter/in/panelGroupLabels";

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

interface DrdCanvas extends FittableCanvas {
    focus(): void;
    isFocused(): boolean;
}

interface FocusEventBus {
    on(event: "canvas.focus.changed", callback: (event: { focused: boolean }) => void): void;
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
    private readonly commandStackBinding = new MutableDisposable();
    // Held here rather than read from the active viewer, so the handle sees the
    // input of every view, not only the open one.
    private readonly propertiesPanelInput = createFlushableDebounceInput(
        PROPERTIES_PANEL_INPUT_DEBOUNCE_MS,
    );
    private readonly viewEditorInput = createFlushableDebounceInput(VIEW_EDITOR_INPUT_DEBOUNCE_MS);
    private activeEventBus?: EventBus;
    private themeController?: ThemeController;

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
                    // After the panel, so its `debounceInput` is the flushable one.
                    debounceInputModule(this.propertiesPanelInput),
                    ...(additionalModules.drd ?? []),
                ],
            },
            // dmn-js adds a view's own modules first, so these replace its `debounceInput`.
            decisionTable: {
                additionalModules: [
                    TranslateModule,
                    DmnSimulationModule.decisionTable,
                    viewEditorInputModule(this.viewEditorInput, "table.clear"),
                    ...(additionalModules.decisionTable ?? []),
                ],
            },
            literalExpression: {
                additionalModules: [
                    TranslateModule,
                    viewEditorInputModule(this.viewEditorInput, "viewer.clear"),
                    ...(additionalModules.literalExpression ?? []),
                ],
            },
            boxedExpression: {
                additionalModules: [
                    TranslateModule,
                    viewEditorInputModule(this.viewEditorInput, "viewer.clear"),
                    ...(additionalModules.boxedExpression ?? []),
                ],
            },
            common: {
                expressionLanguages: options.expressionLanguages ?? DEFAULT_EXPRESSION_LANGUAGES,
                dataTypes: options.dataTypes ?? DEFAULT_DATA_TYPES,
                keyboard: options.keyboard,
            },
            moddleExtensions: {
                camunda: camundaModdleDescriptor,
                ...options.moddleExtensions,
            },
        });

        this.store.add(() => this.modeler.destroy());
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
            const result = await this.modeler.importXML(xml);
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
        if (this.store.isDisposed) {
            return;
        }
        if (!this.themeController) {
            const controller = new ThemeController(
                [this.container, this.options.propertiesPanel.parent],
                THEME_ATTRIBUTE,
            );
            this.themeController = controller;
            this.store.add(() => controller.dispose());
        }
        this.themeController.setMode(theme);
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

    private readonly handleViewsChanged = (event: DmnViewChangedEvent): void => {
        if (this.store.isDisposed) {
            return;
        }

        this.bindActiveViewer();
        this.options.onViewChanged?.(event);
    };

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
        }
    }

    // Only the DRD view has a diagram-js canvas to fit and focus.
    private syncCanvasOverlays(): void {
        this.canvasOverlays.set(undefined);

        if (this.modeler.getActiveView()?.type !== "drd") {
            return;
        }
        const viewer = this.getActiveViewer();
        const canvas = viewer?.get<DrdCanvas>("canvas", false);
        const translate = viewer?.get<Translate>("translate", false);
        const eventBus = viewer?.get<FocusEventBus>("eventBus", false);
        if (!canvas || !translate || !eventBus) {
            return;
        }
        const overlays = new DisposableStore();
        overlays.add(
            installFitViewportButton({
                parent: canvas.getContainer(),
                label: translate("Fit diagram to view"),
                fit: () => fitCanvasToContent(canvas),
                focusCanvas: () => canvas.focus(),
                isCanvasFocused: () => canvas.isFocused(),
                onCanvasFocusChanged: (listener) =>
                    eventBus.on("canvas.focus.changed", (event) => listener(event.focused)),
            }),
        );
        this.canvasOverlays.set(() => overlays.dispose());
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

// Ahead of the view's own listeners, which empty its registry and root.
const FLUSH_BEFORE_CLEAR_PRIORITY = 10_000;

interface ClearEventBus {
    on(event: string, priority: number, callback: () => void): void;
}

/**
 * dmn-js clears the view it leaves before it opens the next one. Input applied
 * after that writes the model but throws while re-rendering, before any
 * listener learns of the change, so the view applies it while it is still live.
 */
function viewEditorInputModule(debounceInput: FlushableDebounceInput, clearEvent: string) {
    const flushBeforeClear = (eventBus: ClearEventBus) =>
        eventBus.on(clearEvent, FLUSH_BEFORE_CLEAR_PRIORITY, () => debounceInput.flush());
    return {
        ...debounceInputModule(debounceInput),
        __init__: [["eventBus", flushBeforeClear]],
    };
}
