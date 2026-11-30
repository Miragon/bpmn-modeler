import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
    claimReminder,
    REMINDER,
    reminderFor,
    reminderKey,
    roleFolderOf,
    type ReminderHookInput,
} from "../../../.claude/hooks/decision-home-reminder.mjs";

const HOOK_PATH = join(__dirname, "../../../.claude/hooks/decision-home-reminder.mjs");
const SETTINGS_PATH = join(__dirname, "../../../.claude/settings.json");
const PROJECT = "/work/bpmn-modeler";

function editOf(filePath: string, extra: Partial<ReminderHookInput> = {}): ReminderHookInput {
    return {
        session_id: "session-1",
        cwd: PROJECT,
        tool_name: "Edit",
        tool_input: { file_path: filePath },
        ...extra,
    };
}

describe("roleFolderOf", () => {
    it.each([
        ["libs/modeler-core/src/diff/service/BpmnDiffService.ts", "service"],
        [
            `${PROJECT}/apps/vscode-plugin/src/deployment/adapter/in/DeploymentWebviewHtml.ts`,
            "adapter",
        ],
        [".claude/worktrees/s4c/packages/bpmn-modeler/src/viewer/service/viewer.ts", "service"],
        ["libs/modeler-core/src/addOns/adapter/service/x.ts", "service"],
        ["apps/intellij-plugin/src/main/kotlin/adapter/out/Store.kt", "adapter"],
    ])("reminds on %s, in %s", (filePath, folder) => {
        expect(roleFolderOf(filePath, PROJECT)).toBe(folder);
    });

    it.each([
        ["a file in domain/", "libs/modeler-core/src/diff/domain/conflictReading.ts"],
        ["a spec", "libs/modeler-core/src/diff/service/BpmnDiffService.spec.ts"],
        ["a browser spec", "packages/bpmn-modeler/src/viewer/service/viewer.browser.spec.ts"],
        ["a fixture", "libs/modeler-core/src/diff/service/__fixtures__/pane.ts"],
        ["a build output", "libs/shared/dist/service/x.js"],
        ["an installed package", "node_modules/foo/service/x.js"],
        ["a file named after a role", "libs/modeler-core/src/service.ts"],
        ["a file outside the project", "/home/someone/service/notes.ts"],
        ["no path", undefined],
        ["an empty path", ""],
    ])("stays silent on %s", (_case, filePath) => {
        expect(roleFolderOf(filePath, PROJECT)).toBeUndefined();
    });
});

describe("reminderKey", () => {
    it("keys the main agent and each subagent apart within one session", () => {
        expect(reminderKey({ session_id: "s" })).toBe("s:main");
        expect(reminderKey({ session_id: "s", agent_id: "a1" })).toBe("s:a1");
    });

    it("has no key without a session", () => {
        expect(reminderKey({})).toBeUndefined();
        expect(reminderKey({ session_id: "" })).toBeUndefined();
    });
});

describe("reminderFor", () => {
    it("adds the rule to the context of an edit in a service, without deciding on the call", () => {
        expect(reminderFor(editOf("libs/x/src/a/service/b.ts"), PROJECT)).toStrictEqual({
            key: "session-1:main",
            output: {
                hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: REMINDER },
            },
        });
    });

    it("asks for nothing on an edit elsewhere or without a session", () => {
        expect(reminderFor(editOf("libs/x/src/a/domain/b.ts"), PROJECT)).toBeUndefined();
        expect(
            reminderFor(editOf("libs/x/src/a/service/b.ts", { session_id: undefined }), PROJECT),
        ).toBeUndefined();
    });

    it("states the rule an agent acts on", () => {
        expect(REMINDER).toContain("name the fact it decides");
        expect(REMINDER).toContain("with a failing spec");
        expect(REMINDER).toContain("does not work one out");
    });
});

describe("claimReminder", () => {
    let stateDir: string | undefined;

    afterEach(() => {
        if (stateDir) rmSync(stateDir, { recursive: true, force: true });
    });

    it("claims each key once", () => {
        stateDir = mkdtempSync(join(tmpdir(), "reminder-spec-"));

        expect(claimReminder("s:main", stateDir)).toBe(true);
        expect(claimReminder("s:main", stateDir)).toBe(false);
        expect(claimReminder("s:a1", stateDir)).toBe(true);
    });
});

describe("the hook process", () => {
    let stateRoot: string | undefined;

    afterEach(() => {
        if (stateRoot) rmSync(stateRoot, { recursive: true, force: true });
    });

    function runHook(input: unknown) {
        stateRoot ??= mkdtempSync(join(tmpdir(), "reminder-process-"));
        return execFileSync(process.execPath, [HOOK_PATH], {
            input: typeof input === "string" ? input : JSON.stringify(input),
            env: { PATH: "", TMPDIR: stateRoot, CLAUDE_PROJECT_DIR: PROJECT },
            encoding: "utf8",
        });
    }

    it("reminds on the first edit in a service and stays silent on the next", () => {
        const edit = editOf(`${PROJECT}/libs/x/src/a/service/b.ts`);

        expect(JSON.parse(runHook(edit))).toStrictEqual({
            hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: REMINDER },
        });
        expect(runHook(edit)).toBe("");
        expect(runHook(editOf(`${PROJECT}/libs/x/src/a/adapter/c.ts`))).toBe("");
    });

    it("reminds a subagent of the same session once more", () => {
        runHook(editOf(`${PROJECT}/libs/x/src/a/service/b.ts`));

        expect(
            runHook(editOf(`${PROJECT}/libs/x/src/a/service/b.ts`, { agent_id: "a1" })),
        ).not.toBe("");
    });

    it.each([
        { case: "input that is no JSON", input: "not json" },
        { case: "an edit in domain/", input: editOf(`${PROJECT}/libs/x/src/a/domain/b.ts`) },
    ])("exits 0 without output for $case", ({ input }) => {
        expect(runHook(input)).toBe("");
    });

    it("runs before every file edit, spawned without a shell", () => {
        const settings = JSON.parse(readFileSync(SETTINGS_PATH, "utf8"));

        expect(settings.hooks.PreToolUse).toContainEqual({
            matcher: "Edit|Write|MultiEdit",
            hooks: [
                {
                    type: "command",
                    command: "node",
                    args: ["${CLAUDE_PROJECT_DIR}/.claude/hooks/decision-home-reminder.mjs"],
                    timeout: 5,
                },
            ],
        });
    });
});
