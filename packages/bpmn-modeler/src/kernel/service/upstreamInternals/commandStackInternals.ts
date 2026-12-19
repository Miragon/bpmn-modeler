/**
 * Typed adapter around diagram-js 15.30 `CommandStack` internals: the running
 * call's actions (each `{ command, context }`), the elements it marked dirty and its trigger live at
 * `commandStack._currentExecution`, which has no public accessor or reset, and
 * `execute`, `undo` and `redo` empty it only when they return normally. The
 * history is `commandStack._stack`, actions in the order they ran, each
 * `{ command, context, id }`, where one id groups an undo step; `_stackIdx` is
 * the last undoable action. Only `clear` empties it. A shape change throws a
 * located error here, and the upstream-shape test pins the installed shape.
 */

import { type CommandElement, commandContextElement } from "../../domain/commandContext";

interface CurrentExecutionShape {
    actions?: unknown;
    dirty?: unknown;
    trigger?: unknown;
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
    const element = commandContextElement(execution.actions[0].context);
    execution.actions.length = 0;
    execution.dirty.length = 0;
    execution.trigger = null;
    return element ? { command, element } : { command };
}

/** One action of the history, as diagram-js keeps it. */
export interface StackedAction {
    /** The undo step it belongs to; consecutive actions with one id undo together. */
    readonly step: unknown;
    readonly command: string;
    readonly context: unknown;
}

interface StackShape {
    _stack: { readonly id?: unknown; readonly command?: unknown; readonly context?: unknown }[];
    _stackIdx: number;
}

function stackOf(commandStack: unknown): StackShape {
    const shape = commandStack as Partial<StackShape> | null;
    if (!Array.isArray(shape?._stack)) {
        throw shapeChanged("`commandStack._stack` to be an array");
    }
    const index = shape._stackIdx;
    if (typeof index !== "number" || index < -1 || index >= shape._stack.length) {
        throw shapeChanged("`commandStack._stackIdx` to index `_stack`");
    }
    return shape as StackShape;
}

/**
 * The history in the order it ran, and how many of its actions an undo can take.
 *
 * @throws {Error} When the installed shape differs.
 */
export function stackedActions(commandStack: unknown): {
    readonly actions: readonly StackedAction[];
    readonly undoable: number;
} {
    const stack = stackOf(commandStack);
    const actions = stack._stack.map((action) => {
        if (typeof action.command !== "string" || action.id === undefined) {
            throw shapeChanged("each action in `commandStack._stack` to name its command and id");
        }
        return { step: action.id, command: action.command, context: action.context };
    });
    return { actions, undoable: stack._stackIdx + 1 };
}

/**
 * Removes the `oldest` undoable actions from the bottom of the history and the
 * `newest` redoable ones from its top, without an event, as `clear(false)`
 * empties it.
 *
 * @throws {Error} When the installed shape differs.
 */
export function dropStackedActions(commandStack: unknown, oldest: number, newest: number): void {
    const stack = stackOf(commandStack);
    const undoable = stack._stackIdx + 1;
    if (oldest > undoable || newest > stack._stack.length - undoable) {
        throw new RangeError(`cannot drop ${oldest} undoable and ${newest} redoable actions`);
    }
    stack._stack.length -= newest;
    stack._stack.splice(0, oldest);
    stack._stackIdx -= oldest;
}
