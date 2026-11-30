export interface ReminderHookInput {
    session_id?: string;
    /** Present when a subagent made the call. */
    agent_id?: string;
    cwd?: string;
    tool_name?: string;
    tool_input?: { file_path?: string };
    [field: string]: unknown;
}

export interface ReminderHookOutput {
    hookSpecificOutput: { hookEventName: "PreToolUse"; additionalContext: string };
}

export const REMINDER: string;
export function roleFolderOf(
    filePath: string | undefined,
    projectDir: string,
): "service" | "adapter" | undefined;
export function reminderKey(input: ReminderHookInput): string | undefined;
export function reminderFor(
    input: ReminderHookInput,
    projectDir: string,
): { key: string; output: ReminderHookOutput } | undefined;
export function claimReminder(key: string, stateDir: string): boolean;
