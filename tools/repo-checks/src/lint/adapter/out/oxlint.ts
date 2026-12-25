import { spawnSync } from "node:child_process";
import { join, normalize } from "node:path";

const BIN = normalize(join(__dirname, "../../../../../../node_modules/.bin"));

/** Runs the repo's Oxlint with the config of `cwd`. A finding is no failure, a broken run is. */
export function runOxlint(cwd: string, args: readonly string[]): string {
    const { error, status, stdout, stderr } = spawnSync(join(BIN, "oxlint"), args, {
        cwd,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, OXLINT_TSGOLINT_PATH: join(BIN, "tsgolint") },
    });
    if (error !== undefined || (status !== 0 && status !== 1)) {
        throw error ?? new Error(`oxlint ${args.join(" ")} ended with ${status}: ${stderr}`);
    }
    return stdout;
}

/** Repo-relative, after `.gitignore` and the config's `ignorePatterns`. */
export function lintedFiles(repoRoot: string): string[] {
    return runOxlint(repoRoot, ["--debug=files", "."])
        .split("\n")
        .map((path) => path.replace(/^\.\//, ""))
        .filter((path) => path !== "");
}
