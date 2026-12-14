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
    /** The field's text before the entry's first waiting call, as the editor showed it. */
    readonly startText?: string;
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
    /**
     * Asked on every call; the origin of an entry's last call is the one {@link FlushableDebounceInput.cancel} returns.
     * @param previous The origin of the entry's earlier call that still waits.
     */
    describeCall?(previous: InputOrigin | undefined): InputOrigin | undefined;
    /** Reads the value a call carries as text, when the call is made. */
    describeValue?(args: readonly unknown[]): string | undefined;
}

/** A selection in a field's text as character offsets; a caret when both are equal. */
export interface InputFieldSelection {
    readonly start: number;
    readonly end: number;
}

/** The field that has the focus, as {@link InputFieldRestore.focusedField} reads it. */
export interface FocusedInputField {
    readonly elementId?: string;
    readonly fieldId: string;
    /** The field's text as the editor shows it, not trimmed. */
    readonly text: string;
    readonly selection: InputFieldSelection;
    /** Whether the focus is in the field's pop-up editor. */
    readonly inPopup: boolean;
}

/** A field of an element, as {@link InputOrigin} names one. */
export interface InputFieldTarget {
    readonly elementId: string;
    readonly fieldId: string;
}

/** What the editor shows for a field after a re-import. */
export type InputFieldReading =
    /** The editor has not drawn the element's field since the last cancel. */
    | { readonly kind: "waiting" }
    | { readonly kind: "found"; readonly text: string }
    /**
     * The editor drew the field inside a closed part, such as a collapsed list item,
     * which it opens again on its own; the field takes input but not the focus.
     */
    | { readonly kind: "hidden"; readonly text: string }
    /** The editor shows the element without the field, or the field takes no input. */
    | { readonly kind: "absent" }
    /** The user clicked or moved the focus since the last cancel. */
    | { readonly kind: "moved" };

/** What {@link InputFieldRestore.writeField} puts into a field. */
export interface InputFieldWrite {
    /** The text to write as typed input; none only gives the field the focus. */
    readonly text?: string;
    readonly selection: InputFieldSelection;
    /** Into the field's pop-up editor, which {@link InputFieldRestore.openPopup} opened. */
    readonly inPopup: boolean;
}

/**
 * How an editor puts the input {@link FlushableDebounceInput.cancel} dropped back into
 * the field it was typed into once a re-import drew it again. The cancel holds the
 * focus away from the diagram until then, so a key meant for the field runs no
 * diagram shortcut.
 */
export interface InputFieldRestore {
    /** The focused field; read before the cancel, which takes the focus out of it. */
    focusedField(): FocusedInputField | undefined;
    /** Reads the field; changes nothing in the editor. */
    readField(target: InputFieldTarget): InputFieldReading;
    /**
     * Opens the field's pop-up editor; `false` when it did not open in time or `signal` aborted.
     * @param signal An `AbortSignal`; typed by what is read, since this library compiles without the DOM.
     */
    openPopup(target: InputFieldTarget, signal: { readonly aborted: boolean }): Promise<boolean>;
    /**
     * Focuses the field, writes the text as typed input, which waits in the debounce
     * like a key, and sets the selection. Keys pressed while the focus was held are
     * inserted at the selection. `false` when the field cannot take it.
     */
    writeField(target: InputFieldTarget, write: InputFieldWrite): boolean;
}

/**
 * An editor's input debounce service (`debounceInput` in the bpmn-io
 * properties panels and the dmn-js editors, `debounce` in form-js): debounces
 * each input as the library default it replaces does, and tracks the calls
 * still waiting, so a save can apply them before it exports the document.
 */
export interface FlushableDebounceInput extends Partial<InputFieldRestore> {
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
                origin: options.describeCall?.(waiting.get(entry)?.origin),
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
