import { execFile } from "node:child_process";

/** Runs a command and resolves with its output; the error names the command and its last output. */
export function runCommand(
    command: string,
    args: readonly string[],
    options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<string> {
    return new Promise((done, fail) => {
        execFile(
            command,
            args,
            { ...options, maxBuffer: 64 << 20, encoding: "utf8" },
            (error, stdout, stderr) => {
                if (error) {
                    const tail = `${stdout}\n${stderr}`.trim().split("\n").slice(-15).join("\n");
                    fail(
                        new Error(`${command} ${args.join(" ")} failed: ${error.message}\n${tail}`),
                    );
                } else {
                    done(stdout.trim());
                }
            },
        );
    });
}
