/**
 * Typed adapter around diagram-js 15.30 `CommandStack` internals: the running
 * call's actions (each `{ command, context }`), the elements it marked dirty and its trigger live at
 * `commandStack._currentExecution`, which has no public accessor or reset, and
 * `execute`, `undo` and `redo` empty it only when they return normally. A shape
 * change throws a located error here, and the upstream-shape test pins the
 * installed shape.
 */

interface CurrentExecutionShape {
    actions?: unknown;
    dirty?: unknown;
    trigger?: unknown;
}

/** A diagram element, as a command's context holds it. */
export interface CommandElement {
    readonly id: string;
    readonly businessObject?: unknown;
}

/** The execution a failed call left open, as it was before the reset. */
export interface AbortedExecution {
    /** The command of the innermost action still open: the one that threw, on an undo the group's first. */
    readonly command: string;
    /** The element the outermost action ran on, where its context names one. */
    readonly element?: CommandElement;
}

function shapeChanged(expected: string): Error {
    return new Error(
        `diagram-js CommandStack internal shape changed: expected ${expected}. ` +
            "Update the kernel's commandStackInternals.ts and its shape test.",
    );
}

function currentExecution(commandStack: unknown): CurrentExecutionShape & {
    actions: { readonly command?: unknown; readonly context?: unknown }[];
    dirty: unknown[];
} {
    const execution = (commandStack as { _currentExecution?: CurrentExecutionShape } | null)
        ?._currentExecution;
    if (!Array.isArray(execution?.actions)) {
        throw shapeChanged("`commandStack._currentExecution.actions` to be an array");
    }
    if (!Array.isArray(execution.dirty)) {
        throw shapeChanged("`commandStack._currentExecution.dirty` to be an array");
    }
    return execution as ReturnType<typeof currentExecution>;
}

function asElement(value: unknown): CommandElement | undefined {
    return typeof value === "object" &&
        value !== null &&
        typeof (value as { id?: unknown }).id === "string"
        ? (value as CommandElement)
        : undefined;
}

function firstOf(value: unknown): unknown {
    return Array.isArray(value) ? value[0] : undefined;
}

// The context keys bpmn-js's and diagram-js's handlers name their element by.
function contextElement(context: unknown): CommandElement | undefined {
    if (typeof context !== "object" || context === null) {
        return undefined;
    }
    const { element, shape, connection, elements, shapes } = context as Record<string, unknown>;
    return (
        asElement(element) ??
        asElement(shape) ??
        asElement(connection) ??
        asElement(firstOf(elements)) ??
        asElement(firstOf(shapes))
    );
}

/**
 * Empties the execution a throwing call left open, as diagram-js's own end of a
 * call does, without firing `elements.changed` or `commandStack.changed`.
 *
 * @returns `undefined` when no execution was open.
 * @throws {Error} When the installed shape differs.
 */
export function resetOpenExecution(commandStack: unknown): AbortedExecution | undefined {
    const execution = currentExecution(commandStack);
    if (execution.actions.length === 0) {
        return undefined;
    }
    const command = execution.actions[execution.actions.length - 1].command;
    if (typeof command !== "string") {
        throw shapeChanged(
            "each action in `commandStack._currentExecution.actions` to name its command",
        );
    }
    const element = contextElement(execution.actions[0].context);
    execution.actions.length = 0;
    execution.dirty.length = 0;
    execution.trigger = null;
    return element ? { command, element } : { command };
}
