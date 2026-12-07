import type { DmnViewType, SurfaceContrast, SurfaceThemeMode } from "@miragon/bpmn-modeler-types";

import type { DmnWarning } from "../domain/operationErrors";

export type { DmnViewType } from "@miragon/bpmn-modeler-types";
export type { DmnWarning, DmnWarningError } from "../domain/operationErrors";

/** The structural DMN element data associated with a view. */
export interface DmnViewElement {
    readonly id: string;
    readonly $type: string;
    readonly name?: string;
    readonly [property: string]: unknown;
}

/** A view returned by {@link DmnModelerHandle.getViews}. */
export interface DmnView {
    readonly id: string;
    readonly name?: string;
    readonly type: DmnViewType;
    readonly element: DmnViewElement;
}

/** Result shared by DMN import and view-open operations. */
export interface DmnOperationResult {
    readonly warnings: DmnWarning[];
}

/** Payload emitted when dmn-js reports that its available or active views changed. */
export interface DmnViewChangedEvent {
    readonly views: DmnView[];
    readonly activeView?: DmnView;
}

/** One expression language shown by decision editors. */
export interface DmnExpressionLanguage {
    readonly value: string;
    readonly label: string;
}

/** Expression-language choices and the language initially used by an editor. */
export interface DmnExpressionLanguages {
    readonly options: DmnExpressionLanguage[];
    readonly defaults?: {
        readonly editor?: string;
    };
}

/** Additional dmn-js dependency-injection modules, grouped by view editor. */
export type DmnAdditionalModules = Partial<Record<DmnViewType, unknown[]>>;

/** Initial keyboard binding for every view editor. Binding defaults to enabled. */
export interface DmnKeyboardOptions {
    readonly bind?: boolean;
}

/**
 * Theme selection for a single instance. The modeler toggles a
 * `data-dmn-theme` attribute on its container + panel parent (the authoritative
 * mechanism — dark rules are scoped under `[data-dmn-theme="dark"]`, so two
 * instances on one page can hold different themes) and mirrors the choice onto a
 * legacy page-global `#theme-link` when the consumer still links one.
 * `"automatic"` follows the OS/browser `prefers-color-scheme` live;
 * `"light"`/`"dark"` force a fixed kind. A host that themes off its own chrome
 * (VS Code `<body>` classes) maps that signal to a forced mode in its adapter —
 * the package does not read host chrome.
 */
export type DmnThemeMode = SurfaceThemeMode;

/**
 * Contrast for a single instance. `"high"` sets a `data-dmn-contrast`
 * attribute next to `data-dmn-theme`, so the theme roles switch to their high
 * contrast values; `"normal"` removes it. A host maps its IDE's high contrast
 * theme to it; the package does not read host chrome.
 */
export type DmnContrastMode = SurfaceContrast;

/** Per-instance configuration for {@link createModeler}. */
export interface DmnModelerOptions {
    /** The properties-panel host owned by this modeler instance. */
    propertiesPanel: { parent: HTMLElement };

    /**
     * Extra DI modules for individual view editors. Caller modules are
     * appended after the facade defaults, allowing deliberate overrides.
     */
    additionalModules?: DmnAdditionalModules;

    /** Extra moddle descriptors, merged over the bundled Camunda descriptor. */
    moddleExtensions?: Record<string, object>;

    /**
     * Expression-language configuration. When supplied it replaces the
     * facade's six-language default.
     */
    expressionLanguages?: DmnExpressionLanguages;

    /** Data types shown by editors. When supplied they replace the defaults. */
    dataTypes?: string[];

    /** Per-editor keyboard configuration. */
    keyboard?: DmnKeyboardOptions;

    /**
     * Colour theme — defaults to `"automatic"`. Theming always engages: the
     * instance gets a `data-dmn-theme` attribute from the first frame regardless
     * of whether this is set.
     */
    theme?: DmnThemeMode;

    /** Contrast — defaults to `"normal"`; switch it live with `setContrast`. */
    contrast?: DmnContrastMode;

    /**
     * UI locale — defaults to the page's current locale (`"en"`). Page-global:
     * the i18n instance is a singleton, so this sets the locale for every modeler
     * on the page. An unknown code resolves to `"en"`.
     */
    locale?: string;

    /** Fired for every active editor `commandStack.changed` notification. */
    onContentChanged?: () => void;

    /** Fired for each upstream `views.changed` notification. */
    onViewChanged?: (event: DmnViewChangedEvent) => void;

    /**
     * Fired once for each non-fatal warning returned by import or open, and for
     * an input a decision view fails to apply before dmn-js leaves it, which a
     * view switch inside dmn-js can cause without a handle call.
     */
    onWarning?: (message: string) => void;
}

/** The independent instance handle returned by {@link createModeler}. */
export interface DmnModelerHandle extends DmnPendingInputHandle {
    /**
     * Load DMN XML, replacing any currently loaded document. An outside write
     * keeps the open view, such as a decision's table, while the new document
     * still holds its element (matched by id); otherwise the first view opens,
     * the decision requirements diagram when the document has one.
     */
    loadDiagram(xml: string): Promise<DmnOperationResult>;

    /** Serialise the current document as formatted DMN XML. */
    exportDiagram(): Promise<string>;

    /** Return the active view, if the loaded document has one. */
    getActiveView(): DmnView | undefined;

    /** Return every view in the loaded document. */
    getViews(): DmnView[];

    /** Open a view previously returned by this handle. */
    openView(view: DmnView): Promise<DmnOperationResult>;

    /** Whether the decision requirements diagram is active. */
    isDrdViewActive(): boolean;

    /** Focus the active DRD canvas; safely does nothing in other views. */
    focusCanvas(): void;

    /** Whether the active DRD canvas owns focus; false in other views. */
    isCanvasFocused(): boolean;

    /**
     * Switch the colour theme live. Toggles this instance's `data-dmn-theme`
     * attribute and mirrors it to a legacy `#theme-link` when present. A no-op
     * once the instance is destroyed.
     */
    setTheme(theme: DmnThemeMode): void;

    /**
     * Switch the contrast live. Toggles this instance's `data-dmn-contrast`
     * attribute. A no-op once the instance is destroyed.
     */
    setContrast(contrast: DmnContrastMode): void;

    /**
     * Set the page-global UI locale and re-open the active view so its already
     * rendered labels re-translate. A no-op when the resolved locale is unchanged
     * (an unknown code resolves to `"en"`). Because it re-opens the active view it
     * re-fires `onViewChanged` and clears that view's undo history, like a
     * re-import; the DRD viewbox is preserved.
     */
    setLocale(locale: string): Promise<void>;

    /**
     * Tear down this instance and all of its listeners and observers. Idempotent.
     * Afterwards every other member except the no-op `setTheme` and `setContrast` throws
     * `NoModelerError` (async members reject with it).
     */
    destroy(): void;

    /**
     * Unstable escape hatch into the active dmn-js viewer's DI graph. The
     * service names and returned shapes are not covered by this facade's API.
     */
    getService<T = unknown>(name: string): T;
}

/**
 * Input a view editor holds in its input debounce, so it is not in the
 * document or an export yet. A host applies it before it exports for a save.
 */
export interface DmnPendingInputHandle {
    /** Whether such input waits; `false` once destroyed. */
    hasPendingInput(): boolean;

    /**
     * Applies that input to the document now. A no-op once destroyed. Input that
     * fails does not hold back the rest; its error is thrown once the rest is applied.
     */
    flushPendingInput(): void;
}

/** Factory signature for one independent DMN modeler instance. */
export type CreateDmnModeler = (
    container: HTMLElement,
    options: DmnModelerOptions,
) => Promise<DmnModelerHandle>;
