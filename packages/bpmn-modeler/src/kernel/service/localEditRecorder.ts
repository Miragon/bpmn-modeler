import type { DisposableStore } from "@miragon/bpmn-modeler-types";

import {
    LocalEditHistory,
    type RecordedEdit,
    type ReplayableEdits,
} from "../domain/localEditHistory";
import { type LocalEditStep, recordsChange } from "../domain/localEditStep";
import {
    anchorOf,
    boundsOf,
    currentValueOf,
    type EditedElement,
    isPropertyValue,
    labelOf,
    positionOf,
    propertyOf,
    waypointsOf,
} from "./localEditValues";

type CommandContext = Readonly<Record<string, unknown>>;

export interface RecordedCommandStack {
    execute(command: string, context: CommandContext): unknown;
    undo(): unknown;
    redo(): unknown;
    canUndo(): boolean;
    canRedo(): boolean;
}

interface ClearEventBus {
    on(event: "diagram.clear", listener: () => void): void;
    off(event: "diagram.clear", listener: () => void): void;
}

/** The steps a root command will have set, read once it ran; `undefined` when no step describes it. */
type StepsAfter = () => readonly LocalEditStep[];

const DERIVED_COMMANDS: ReadonlySet<string> = new Set(["elements.alignToOrigin"]);

// Keys whose value is no plain attribute of the element: `id` renames the element, `di` is its drawing.
const NOT_REPLAYED_KEYS: ReadonlySet<string> = new Set(["id", "di"]);

function propertySteps(element: EditedElement, properties: unknown): StepsAfter | undefined {
    if (typeof properties !== "object" || properties === null) {
        return undefined;
    }
    const entries = Object.entries(properties);
    const plain = entries.every(
        ([key, value]) => !NOT_REPLAYED_KEYS.has(key) && isPropertyValue(value),
    );
    if (!plain) {
        return undefined;
    }
    const befores: LocalEditStep[] = [];
    for (const [key] of entries) {
        const before = propertyOf(element, key);
        if (!isPropertyValue(before)) {
            return undefined;
        }
        befores.push({ kind: "property", elementId: element.id, key, before, after: before });
    }
    return () =>
        befores.map((step) => ({ ...step, after: currentValueOf(step, element) }) as LocalEditStep);
}

function moveSteps(context: CommandContext): StepsAfter | undefined {
    const shapes = context.shapes as readonly EditedElement[] | undefined;
    const hints = context.hints as { attach?: unknown } | undefined;
    const newParent = context.newParent as EditedElement | undefined;
    const reparents =
        newParent !== undefined && shapes?.some((shape) => shape.parent !== newParent);
    if (!shapes || context.newHost || hints?.attach || reparents) {
        return undefined;
    }
    const befores = shapes.map((shape) => ({
        shape,
        before: positionOf(shape),
        anchor: anchorOf(shape),
    }));
    const anchorsBefore = befores.map(({ anchor }) => anchor && positionOf(anchor));
    return () =>
        befores.map(({ shape, before }, index) => ({
            kind: "move",
            elementId: shape.id,
            before,
            after: positionOf(shape),
            ...(anchorsBefore[index] ? { anchorBefore: anchorsBefore[index] } : {}),
        }));
}

/** Reads what a whitelisted root command is about to change, before it runs. */
function stepsOf(command: string, context: CommandContext): StepsAfter | undefined {
    switch (command) {
        case "element.updateLabel": {
            const element = context.element as EditedElement;
            const owner = element.labelTarget ?? element;
            const before = labelOf(owner);
            return () => [{ kind: "label", elementId: owner.id, before, after: labelOf(owner) }];
        }
        case "element.updateProperties": {
            return propertySteps(context.element as EditedElement, context.properties);
        }
        case "element.updateModdleProperties": {
            const element = context.element as EditedElement;
            return context.moddleElement === element.businessObject
                ? propertySteps(element, context.properties)
                : undefined;
        }
        case "elements.move":
            return moveSteps(context);
        case "shape.resize": {
            const shape = context.shape as EditedElement;
            const before = boundsOf(shape);
            return () => [{ kind: "resize", elementId: shape.id, before, after: boundsOf(shape) }];
        }
        case "connection.updateWaypoints": {
            const connection = context.connection as EditedElement;
            const before = waypointsOf(connection);
            return () => [
                {
                    kind: "waypoints",
                    elementId: connection.id,
                    before,
                    after: waypointsOf(connection),
                },
            ];
        }
        default:
            return undefined;
    }
}

function recordedEditOf(command: string, stepsAfter: StepsAfter | undefined): RecordedEdit {
    if (DERIVED_COMMANDS.has(command)) {
        return { kind: "derived" };
    }
    return stepsAfter
        ? { kind: "steps", steps: stepsAfter().filter(recordsChange) }
        : { kind: "opaque", command };
}

/**
 * Keeps the user's committed edits since the last import as steps, one value of
 * one element each, so a re-import of an outside change can apply them again.
 * Only root commands count: their nested commands follow from them.
 */
export class LocalEditRecorder {
    private history = LocalEditHistory.empty();

    wrap(
        store: DisposableStore,
        commandStack: RecordedCommandStack,
        eventBus: ClearEventBus,
    ): void {
        let depth = 0;
        const execute = commandStack.execute.bind(commandStack);
        const undo = commandStack.undo.bind(commandStack);
        const redo = commandStack.redo.bind(commandStack);
        commandStack.execute = (command, context) => {
            depth++;
            try {
                if (depth > 1) {
                    return execute(command, context);
                }
                const stepsAfter = stepsOf(command, context);
                const result = execute(command, context);
                this.history = this.history.recorded(recordedEditOf(command, stepsAfter));
                return result;
            } finally {
                depth--;
            }
        };
        commandStack.undo = () => {
            const undoes = depth === 0 && commandStack.canUndo();
            depth++;
            try {
                const result = undo();
                if (undoes) this.history = this.history.undone();
                return result;
            } finally {
                depth--;
            }
        };
        commandStack.redo = () => {
            const redoes = depth === 0 && commandStack.canRedo();
            depth++;
            try {
                const result = redo();
                if (redoes) this.history = this.history.redone();
                return result;
            } finally {
                depth--;
            }
        };
        // Below the import carry's capture, alongside the command stack's own clear.
        const forget = (): void => {
            this.history = LocalEditHistory.empty();
        };
        eventBus.on("diagram.clear", forget);
        store.add(() => eventBus.off("diagram.clear", forget));
    }

    /** The edits since the last import; the window starts empty again. */
    take(): ReplayableEdits {
        const edits = this.history.replayable();
        this.history = LocalEditHistory.empty();
        return edits;
    }
}
