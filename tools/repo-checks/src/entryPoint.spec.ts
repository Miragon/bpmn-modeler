import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import { isEntryPoint } from "../../../.github/scripts/entry-point.mjs";

const workspace = mkdtempSync(join(tmpdir(), "entry-point-"));
const realDir = join(workspace, "real");
const linkedDir = join(workspace, "linked");
mkdirSync(realDir);
symlinkSync(realDir, linkedDir, "dir");
writeFileSync(join(realDir, "check.mjs"), "");
writeFileSync(join(realDir, "other.mjs"), "");

afterAll(() => rmSync(workspace, { recursive: true, force: true }));

describe("isEntryPoint", () => {
    it.each([
        {
            invokedAs: "its real absolute path",
            moduleDir: realDir,
            entry: join(realDir, "check.mjs"),
            expected: true,
        },
        {
            invokedAs: "an absolute path through a symlink",
            moduleDir: realDir,
            entry: join(linkedDir, "check.mjs"),
            expected: true,
        },
        {
            invokedAs: "a path relative to the working directory",
            moduleDir: realDir,
            entry: relative(process.cwd(), join(realDir, "check.mjs")),
            expected: true,
        },
        {
            invokedAs: "its real path with symlinks preserved",
            moduleDir: linkedDir,
            entry: join(realDir, "check.mjs"),
            expected: true,
        },
        {
            invokedAs: "another script",
            moduleDir: realDir,
            entry: join(realDir, "other.mjs"),
            expected: false,
        },
        {
            invokedAs: "a script that does not exist",
            moduleDir: realDir,
            entry: join(realDir, "missing.mjs"),
            expected: false,
        },
        { invokedAs: "no script", moduleDir: realDir, entry: "", expected: false },
    ])("answers $expected when node runs $invokedAs", ({ moduleDir, entry, expected }) => {
        const moduleUrl = pathToFileURL(join(moduleDir, "check.mjs")).href;

        expect(isEntryPoint(moduleUrl, entry)).toBe(expected);
    });
});
