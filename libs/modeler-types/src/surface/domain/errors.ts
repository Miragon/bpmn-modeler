export class NoModelerError extends Error {
    constructor() {
        super("Modeler is not initialized!");
    }
}

/**
 * Thrown when a modeler is created for an unknown engine string.
 */
export class UnsupportedEngineError extends Error {
    /**
     * @param engine The unrecognised engine string.
     */
    constructor(engine: string) {
        super(`Unsupported engine: ${engine}`);
    }
}

// An import can report one warning per shape, thousands on a large model.
const SHOWN_ENTRIES = 10;

/**
 * A list for a log line: the first ten entries by their message, then how many more.
 * @param errors bpmn-js types its import warnings as `string[]` but reports
 *   `{ message, ... }` objects.
 */
export function formatErrors(errors: readonly unknown[]): string {
    if (!errors) return "";
    const shown = errors
        .slice(0, SHOWN_ENTRIES)
        .map((entry) => `\n- ${describeEntry(entry)}`)
        .join("");
    const more = errors.length - SHOWN_ENTRIES;
    return more > 0 ? `${shown}\n- and ${more} more` : shown;
}

function describeEntry(entry: unknown): string {
    if (typeof entry === "object" && entry !== null && "message" in entry) {
        return String(entry.message);
    }
    return String(entry);
}
