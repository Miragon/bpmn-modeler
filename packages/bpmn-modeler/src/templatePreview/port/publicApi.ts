import type { Engine } from "@miragon/bpmn-modeler-types";

import type { ContrastMode, ThemeMode } from "../../kernel/domain/themeMode";

export interface TemplatePreviewOptions {
    /** Defaults to `"automatic"`. */
    theme?: ThemeMode;
    /** Defaults to `"normal"`. */
    contrast?: ContrastMode;
    /** Page-global like the modeler's; omit to keep the host's current language. */
    locale?: string;
}

export interface TemplatePreviewOutcome {
    /** Whether the panel now shows this template; otherwise it keeps the last one that did. */
    rendered: boolean;
    /** Why the template was rejected or could not be shown. */
    errors: string[];
    /** The element type the preview cannot show yet, for a template that is otherwise fine. */
    unsupportedType?: string;
}

/** The handle {@link createTemplatePreview} resolves to. */
export interface TemplatePreviewHandle {
    /** Renders the properties panel `template` produces on a fresh element of its type. */
    show(template: object, engine: Engine): Promise<TemplatePreviewOutcome>;
    setTheme(theme: ThemeMode): void;
    setContrast(contrast: ContrastMode): void;
    /** Page-global; re-renders the shown template in the new language. */
    setLocale(locale: string): void;
    destroy(): void;
}
