import { SearchPadAcrossImport, type SearchPadDiagram } from "@miragon/bpmn-modeler-browser";

interface EventBus {
    on(event: "diagram.clear" | "import.done", callback: () => void): void;
}

interface Injector {
    get<T>(name: string, strict: false): T | undefined;
}

/**
 * dmn-js clears the DRD and imports into the same viewer, so diagram-js keeps an
 * open search pad across the import. dmn-js clears it once to leave the view and
 * again to open it, so the first clear holds the pad and the import refreshes it.
 * A failure is reported once, not rethrown: the event bus would rethrow it out of
 * the import.
 */
export function searchPadAcrossImportModule(onFailed: (error: unknown) => void) {
    const carrySearchPad = (eventBus: EventBus, injector: Injector) => {
        const diagram = (): SearchPadDiagram => ({
            searchPad: injector.get("searchPad", false),
            canvas: injector.get("canvas", false),
            elementRegistry: injector.get("elementRegistry", false),
        });
        let holding = false;
        let held: SearchPadAcrossImport | undefined;
        const reported = (step: () => void) => {
            try {
                step();
            } catch (error) {
                onFailed(error);
            }
        };
        eventBus.on("diagram.clear", () => {
            if (!holding) {
                holding = true;
                reported(() => (held = SearchPadAcrossImport.holdOpen(diagram().searchPad)));
            }
        });
        eventBus.on("import.done", () => {
            const refreshing = held;
            holding = false;
            held = undefined;
            reported(() => refreshing?.refreshOn(diagram()));
        });
    };
    return { __init__: [["eventBus", "injector", carrySearchPad]] };
}
