import debounce from "lodash/debounce.js";

// An entry may debounce twice (a number field inside a FEEL field), so one pass
// can schedule another; the cap stops input that schedules itself on every run.
const MAX_FLUSH_PASSES = 10;

interface DebouncedInput<Args extends unknown[]> {
    (...args: Args): void;
    flush(): void;
    cancel(): void;
}

/** Where a debounced call was typed, as the editor that owns the service describes it. */
export interface InputOrigin {
    readonly elementId?: string;
    readonly fieldId?: string;
}

/** A waiting call that {@link FlushableDebounceInput.cancel} dropped. */
export interface DroppedInput {
    /** The arguments of the entry's last call. */
    readonly args: readonly unknown[];
    readonly origin: InputOrigin | undefined;
    /** The value of the entry's last call as text, as {@link FlushableDebounceInputOptions.describeValue} read it. */
    readonly text: string | undefined;
}

export interface FlushableDebounceInputOptions {
    /** Asked on every call; the origin of an entry's last call is the one {@link FlushableDebounceInput.cancel} returns. */
    describeCall?(): InputOrigin | undefined;
    /** Reads the value a call carries as text, when the call is made. */
    describeValue?(args: readonly unknown[]): string | undefined;
}

/**
 * An editor's input debounce service (`debounceInput` in the bpmn-io
 * properties panels and the dmn-js editors, `debounce` in form-js): debounces
 * each input as the library default it replaces does, and tracks the calls
 * still waiting, so a save can apply them before it exports the document.
 */
export interface FlushableDebounceInput {
    <Args extends unknown[]>(apply: (...args: Args) => void): DebouncedInput<Args>;
    /** Whether an input still waits in its debounce. */
    hasPending(): boolean;
    /**
     * Runs every waiting call now, and the calls those runs debounce in turn.
     * A failing call does not hold back the others; its error is rethrown
     * once the rest have run.
     */
    flush(): void;
    /** Drops every waiting call without running it and returns what it dropped. */
    cancel(): readonly DroppedInput[];
}

interface WaitingInput {
    flush(): void;
    cancel(): void;
}

export function createFlushableDebounceInput(
    delayMs: number,
    options: FlushableDebounceInputOptions = {},
): FlushableDebounceInput {
    // Each waiting entry with its last call; a Map keeps the order entries first waited in.
    const waiting = new Map<WaitingInput, DroppedInput>();

    function debounceInput<Args extends unknown[]>(
        apply: (...args: Args) => void,
    ): DebouncedInput<Args> {
        const scheduled = debounce((...args: Args) => {
            waiting.delete(entry);
            apply(...args);
        }, delayMs);
        const entry: WaitingInput = {
            flush: () => {
                scheduled.flush();
            },
            cancel: () => {
                waiting.delete(entry);
                scheduled.cancel();
            },
        };
        return Object.assign((...args: Args) => {
            waiting.set(entry, {
                args,
                origin: options.describeCall?.(),
                text: options.describeValue?.(args),
            });
            scheduled(...args);
        }, entry);
    }

    return Object.assign(debounceInput, {
        hasPending: () => waiting.size > 0,
        flush: () => {
            const failures: unknown[] = [];
            for (let pass = 0; pass < MAX_FLUSH_PASSES && waiting.size > 0; pass++) {
                for (const entry of [...waiting.keys()]) {
                    try {
                        entry.flush();
                    } catch (failure) {
                        failures.push(failure);
                    }
                }
            }
            if (failures.length > 0) {
                throw failures[0];
            }
        },
        cancel: () => {
            const dropped = [...waiting.values()];
            for (const entry of [...waiting.keys()]) {
                entry.cancel();
            }
            return dropped;
        },
    });
}
