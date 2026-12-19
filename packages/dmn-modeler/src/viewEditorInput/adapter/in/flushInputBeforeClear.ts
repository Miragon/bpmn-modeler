import type { FlushableDebounceInput } from "@miragon/bpmn-modeler-types";

export const DECISION_TABLE_CLEAR_EVENT = "table.clear";
export const VIEWER_CLEAR_EVENT = "viewer.clear";

export type ViewClearEvent = typeof DECISION_TABLE_CLEAR_EVENT | typeof VIEWER_CLEAR_EVENT;

// Ahead of the view's own listeners, which empty its registry and root.
const FLUSH_BEFORE_CLEAR_PRIORITY = 10_000;

interface ClearEventBus {
    on(event: ViewClearEvent, priority: number, callback: () => void): void;
}

/**
 * dmn-js clears the view it leaves before it opens the next one. Input applied
 * after that writes the model but throws while re-rendering, before any
 * listener learns of the change, so the view applies it while it is still live.
 * A failing input is reported, not rethrown: the event bus would rethrow it out
 * of `clear()` and abort the view switch or the import that cleared the view.
 */
export function flushInputBeforeClearModule(
    debounceInput: FlushableDebounceInput,
    clearEvent: ViewClearEvent,
    onFlushFailed: (error: unknown) => void,
) {
    const flushBeforeClear = (eventBus: ClearEventBus) =>
        eventBus.on(clearEvent, FLUSH_BEFORE_CLEAR_PRIORITY, () => {
            try {
                debounceInput.flush();
            } catch (error) {
                onFlushFailed(error);
            }
        });
    return { __init__: [["eventBus", flushBeforeClear]] };
}
