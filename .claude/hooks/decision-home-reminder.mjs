#!/usr/bin/env node
// PreToolUse hook on Edit, Write and MultiEdit: on an agent's first edit of a
// file in a service/ or adapter/ folder, adds the rule of where a decision
// belongs to the model's context. Once per session and agent, so a subagent
// gets it too. Reads the path only. Fails open: any error exits silently.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { argv, env, stdin, stdout } from "node:process";
import { pathToFileURL } from "node:url";

export const REMINDER = [
    "Where a decision belongs (shown once per session, on the first edit in a service/ or adapter/ folder):",
    "before you write a condition, a comparison, a filter, or a read before and after a call here, name the fact it decides.",
    "If an object you already hold could answer it, add the answer there first, with a failing spec.",
    'A service or adapter may act on an answer (`if (decision.kind === "confirm")`); it does not work one out.',
    "The `architecture` skill says where each rule goes; the `tdd` skill how to start it.",
].join(" ");

const ROLE_FOLDERS = new Set(["service", "adapter"]);
const SKIPPED_FOLDERS = new Set(["node_modules", "dist", "__fixtures__"]);
const SPEC_FILE = /\.(spec|test)\.[cm]?[jt]sx?$/;

/** The role folder a file sits in, when an edit there should get the reminder. */
export function roleFolderOf(filePath, projectDir) {
    if (typeof filePath !== "string" || filePath === "") return undefined;
    const path = relative(projectDir, resolve(projectDir, filePath));
    if (path === "" || path.startsWith("..") || isAbsolute(path)) return undefined;
    if (SPEC_FILE.test(basename(path))) return undefined;
    const folders = path.split(sep).slice(0, -1);
    if (folders.some((folder) => SKIPPED_FOLDERS.has(folder))) return undefined;
    return folders.findLast((folder) => ROLE_FOLDERS.has(folder));
}

/** One reminder per session and agent: a subagent shares its parent's session. */
export function reminderKey(input) {
    if (typeof input?.session_id !== "string" || input.session_id === "") return undefined;
    return `${input.session_id}:${input.agent_id ?? "main"}`;
}

/** The reminder this edit asks for, before checking whether the agent got it already. */
export function reminderFor(input, projectDir) {
    const key = reminderKey(input);
    if (key === undefined) return undefined;
    if (roleFolderOf(input.tool_input?.file_path, projectDir) === undefined) return undefined;
    return {
        key,
        output: {
            hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: REMINDER },
        },
    };
}

/** Claims the reminder for a key; false when an earlier edit already claimed it. */
export function claimReminder(key, stateDir) {
    mkdirSync(stateDir, { recursive: true });
    const marker = join(stateDir, createHash("sha256").update(key).digest("hex"));
    try {
        writeFileSync(marker, "", { flag: "wx" });
        return true;
    } catch (error) {
        if (error?.code === "EEXIST") return false;
        throw error;
    }
}

function main() {
    const input = JSON.parse(readFileSync(stdin.fd, "utf8"));
    const projectDir = env.CLAUDE_PROJECT_DIR || input.cwd;
    if (typeof projectDir !== "string" || projectDir === "") return;
    const reminder = reminderFor(input, projectDir);
    if (reminder === undefined) return;
    if (!claimReminder(reminder.key, join(tmpdir(), "claude-decision-home-reminder"))) return;
    stdout.write(`${JSON.stringify(reminder.output)}\n`);
}

if (import.meta.url === pathToFileURL(argv[1] ?? "").href) {
    try {
        main();
    } catch {
        // Fails open: a reminder must never stand between an agent and its edit.
    }
}
