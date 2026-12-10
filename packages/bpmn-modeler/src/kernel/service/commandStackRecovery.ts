import { lostElementOf, stoppedCommandReport } from "../domain/lostEdit";
import { COMMAND_STACK_CALLS, type CommandStackCall } from "../domain/stoppedCommand";
import { shownNameOf } from "./elementNames";
import type { SurfaceReporter } from "./reporting";
import { resetOpenExecution } from "./upstreamInternals/commandStackInternals";

type RecoverableCommandStack = Record<CommandStackCall, (...args: unknown[]) => unknown>;

function reasonOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * A command that throws while it runs leaves diagram-js's current execution
 * open, and from then on no edit fires `commandStack.changed`: nothing is redrawn
 * or saved. When the outermost `execute`, `undo` or `redo` throws, this ends the
 * open execution, reports the lost edit, and rethrows, so the caller does not go
 * on as if it ran.
 */
export function recoverFromFailedCommands(
    commandStack: RecoverableCommandStack,
    reporter: SurfaceReporter,
): void {
    // Handlers run nested commands through the same three methods.
    let depth = 0;
    for (const call of COMMAND_STACK_CALLS) {
        const run = commandStack[call].bind(commandStack);
        commandStack[call] = (...args: unknown[]): unknown => {
            depth++;
            try {
                return run(...args);
            } catch (error) {
                if (depth === 1) {
                    stop(commandStack, call, error, reporter);
                }
                throw error;
            } finally {
                depth--;
            }
        };
    }
}

function stop(
    commandStack: RecoverableCommandStack,
    call: CommandStackCall,
    error: unknown,
    reporter: SurfaceReporter,
): void {
    try {
        const aborted = resetOpenExecution(commandStack);
        if (aborted) {
            reporter.reportLostEdit(
                stoppedCommandReport(
                    { call, command: aborted.command, reason: reasonOf(error) },
                    lostElementOf(aborted.element, shownNameOf(aborted.element)),
                ),
            );
        }
    } catch (shapeError) {
        reporter.reportError(shapeError);
    }
}
