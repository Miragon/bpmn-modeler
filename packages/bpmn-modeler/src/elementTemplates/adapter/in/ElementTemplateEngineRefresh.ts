import {
    DIAGRAM_PATCHED,
    ExecutionPlatformAttributes,
    type ExecutionPlatformDefinitions,
} from "@miragon/bpmn-modeler-types/domain";

import { deriveEngines, type Engines } from "../../domain/templateEngines";

// Below every default import.done listener and bpmn-js-bpmnlint's 500: the facade refreshed
// the engines after the import resolved. Independent of the transaction-boundary re-show.
const TEMPLATE_ENGINE_REFRESH_PRIORITY = 250;

interface ImportDoneEventBus {
    on(
        event: "import.done",
        priority: number,
        listener: (event: { error?: unknown }) => void,
    ): void;
    on(event: typeof DIAGRAM_PATCHED, priority: number, listener: () => void): void;
}

interface Bpmnjs {
    getDefinitions(): ExecutionPlatformDefinitions | undefined;
}

interface ElementTemplatesEngines {
    setEngines(engines: Engines): void;
}

interface OptionalInjector {
    get<T>(name: string, strict: false): T | null;
}

/**
 * Gates element templates on the engine version each imported diagram declares;
 * a diagram that declares none clears the previous version. bpmn-js fires
 * `import.done` on a failed import too, which keeps the previous diagram. A
 * patched peer change can declare another version too; only a different one
 * is handed over, since the templates rebuild on every hand-over.
 */
export class ElementTemplateEngineRefresh {
    static $inject = ["eventBus", "bpmnjs", "injector"];

    private handed?: string;

    constructor(
        eventBus: ImportDoneEventBus,
        private readonly bpmnjs: Bpmnjs,
        private readonly injector: OptionalInjector,
    ) {
        eventBus.on("import.done", TEMPLATE_ENGINE_REFRESH_PRIORITY, (event) => {
            if (!event.error) this.refresh(true);
        });
        eventBus.on(DIAGRAM_PATCHED, TEMPLATE_ENGINE_REFRESH_PRIORITY, () => this.refresh(false));
    }

    private refresh(always: boolean): void {
        // Looked up here, not at construction, so the templates service is built when it was before.
        const elementTemplates = this.injector.get<ElementTemplatesEngines>(
            "elementTemplates",
            false,
        );
        const definitions = this.bpmnjs.getDefinitions();
        const engines = deriveEngines(
            definitions ? new ExecutionPlatformAttributes(definitions).read() : {},
        );
        const key = JSON.stringify(engines);
        if (!always && key === this.handed) return;
        this.handed = key;
        elementTemplates?.setEngines(engines);
    }
}
