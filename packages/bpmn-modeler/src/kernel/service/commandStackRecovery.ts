import { type CommandStackCall, stoppedCommandWarning } from "../domain/stoppedCommand";
import type { SurfaceReporter } from "./reporting";
import { resetOpenExecution } from "./upstreamInternals/commandStackInternals";

type RecoverableCommandStack = Record<CommandStackCall, (...args: unknown[]) => unknown>;

const CALLS: readonly CommandStackCall[] = ["execute", "undo", "redo"];

function reasonOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * A command that throws while it runs leaves diagram-js's current execution
 * open, and from then on no edit fires `commandStack.changed`: nothing is redrawn
 * or saved. When the outermost `execute`, `undo` or `redo` throws, this ends the
 * open execution, warns, and rethrows, so the caller does not go on as if it ran.
 */
export function recoverFromFailedCommands(
    commandStack: RecoverableCommandStack,
    reporter: SurfaceReporter,
): void {
    // Handlers run nested commands through the same three methods.
    let depth = 0;
    for (const call of CALLS) {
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
            reporter.warn(
                stoppedCommandWarning({ call, command: aborted.command, reason: reasonOf(error) }),
            );
        }
    } catch (shapeError) {
        reporter.reportError(shapeError);
    }
}
