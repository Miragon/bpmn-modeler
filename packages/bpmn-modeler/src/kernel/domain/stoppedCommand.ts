/** The command stack calls that run a command. */
export const COMMAND_STACK_CALLS = ["execute", "undo", "redo"] as const;

/** The command stack call that threw while its command ran. */
export type CommandStackCall = (typeof COMMAND_STACK_CALLS)[number];

/** A command the kernel stopped because it threw while it ran. */
export interface StoppedCommand {
    readonly call: CommandStackCall;
    /** The command that threw. */
    readonly command: string;
    readonly reason: string;
}

const WHAT_STOPPED = {
    execute: (command: string) => `the "${command}" command`,
    undo: (command: string) => `the undo of "${command}"`,
    redo: (command: string) => `the redo of "${command}"`,
} as const satisfies Record<CommandStackCall, (command: string) => string>;

/** The line a host logs for a command the kernel stopped. */
export function stoppedCommandWarning({ call, command, reason }: StoppedCommand): string {
    return (
        `Stopped ${WHAT_STOPPED[call](command)} after it failed: ${reason}. ` +
        "What it changed before the failure stays in the diagram and is saved with the next edit"
    );
}
