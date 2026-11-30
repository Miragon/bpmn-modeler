import type { Engine } from "@miragon/bpmn-modeler-types";

import type { ThemeMode } from "../../kernel/domain/themeMode";
import type { CoreModelerServices } from "../../kernel/port/coreServices";

/** The editing surface a preview renders a template on. */
export interface PreviewModeler {
    newDiagram(): Promise<unknown>;
    setElementTemplates(templates: object[]): void;
    setTheme(theme: ThemeMode): void;
    getService<K extends keyof CoreModelerServices>(name: K): CoreModelerServices[K];
    getService<T = unknown>(name: string): T;
    destroy(): void;
}

export interface PreviewModelerRequest {
    /** Offscreen; nothing on it is ever shown or exported. */
    canvas: HTMLElement;
    engine: Engine;
    theme: ThemeMode;
    panelParent: HTMLElement;
    onElementTemplatesErrors(errors: unknown[]): void;
}

/** Builds one modeler per engine the preview shows; the preset decides its features. */
export type CreatePreviewModeler = (request: PreviewModelerRequest) => Promise<PreviewModeler>;
