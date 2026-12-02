import { readModuleCode } from "@miragon/architecture-testing";
import { describe, expect, it } from "vitest";

import type { FileChange } from "../../history/domain/commitHistory";
import { moveOnlyFiles, scriptsToCompare } from "./moveOnlyChanges";

const A = "libs/core/src/a.ts";
const RENAMED_A = "libs/core/src/layout/a.ts";
const B = "libs/core/src/b.ts";
const C = "libs/core/src/c.ts";

interface ChangedText {
    readonly path: string;
    /** Unset for an added file. */
    readonly base?: string;
    readonly head: string;
}

function moveOnly(files: readonly ChangedText[]): string[] {
    return [
        ...moveOnlyFiles(
            files.map(({ path, base, head }) => ({
                path,
                base: base === undefined ? undefined : readModuleCode(path, base),
                head: readModuleCode(path, head),
            })),
        ),
    ];
}

const KEEP = "export function keep() {\n    return 1;\n}\n";
const MOVED = "export function moved(value: number) {\n    return value * 2;\n}\n";

describe("move-only changes", () => {
    it.each<{ case: string; files: ChangedText[]; expected: string[] }>([
        {
            case: "an import-only diff",
            files: [
                {
                    path: A,
                    base: `import { x } from "./x";\n\n${KEEP}`,
                    head: `import { x, y } from "./xy";\n\n${KEEP}`,
                },
            ],
            expected: [A],
        },
        {
            case: "an export-from-only diff",
            files: [
                {
                    path: A,
                    base: `export { x } from "./x";\n${KEEP}`,
                    head: `export { x } from "./moved/x";\nexport type { Y } from "./y";\n${KEEP}`,
                },
            ],
            expected: [A],
        },
        {
            case: "a comment-only diff",
            files: [
                {
                    path: A,
                    base: `// Old note.\n${KEEP}`,
                    head: "/** New note. */\nexport function keep() {\n    // why\n    return 1;\n}\n",
                },
            ],
            expected: [A],
        },
        {
            case: "a renamed file with import changes",
            files: [
                {
                    path: RENAMED_A,
                    base: `import { x } from "./x";\n${KEEP}`,
                    head: `import { x } from "../x";\n${KEEP}`,
                },
            ],
            expected: [RENAMED_A],
        },
        {
            case: "a move out to a file the branch touched",
            files: [
                {
                    path: A,
                    base: `${KEEP}\n${MOVED}`,
                    head: `import { moved } from "./b";\n\n${KEEP}`,
                },
                { path: B, head: MOVED },
            ],
            expected: [A],
        },
        {
            case: "a move out to a file the branch modified, which gains code itself",
            files: [
                { path: A, base: `${KEEP}\n${MOVED}`, head: KEEP },
                { path: B, base: "export const b = 1;\n", head: `export const b = 1;\n${MOVED}` },
            ],
            expected: [A],
        },
        {
            case: "a removal whose name an added file declares",
            files: [
                { path: A, base: `${KEEP}\n${MOVED}`, head: KEEP },
                { path: B, head: `export const b = 1;\n${MOVED}` },
            ],
            expected: [A],
        },
    ])("skips $case", ({ files, expected }) => {
        expect(moveOnly(files)).toEqual(expected);
    });

    it.each<{ case: string; files: ChangedText[] }>([
        {
            case: "a move out to a file the branch did not touch",
            files: [
                {
                    path: A,
                    base: `${KEEP}\n${MOVED}`,
                    head: `import { moved } from "./b";\n${KEEP}`,
                },
            ],
        },
        {
            case: "a removal that reappears nowhere",
            files: [
                { path: A, base: `${KEEP}\n${MOVED}`, head: KEEP },
                { path: C, base: "export const c = 1;\n", head: "export const c = 2;\n" },
            ],
        },
        {
            case: "a move out plus a body change elsewhere in the file",
            files: [
                {
                    path: A,
                    base: `${KEEP}\n${MOVED}`,
                    head: "export function keep() {\n    return 2;\n}\n",
                },
                { path: B, head: MOVED },
            ],
        },
        {
            case: "a changed declaration that another touched file declares too",
            files: [
                { path: A, base: KEEP, head: "export function keep() {\n    return 2;\n}\n" },
                { path: B, head: KEEP },
            ],
        },
        {
            case: "a statement without a name that left",
            files: [
                { path: A, base: `${KEEP}\nrun();\n`, head: KEEP },
                { path: B, head: "run();\n" },
            ],
        },
        {
            case: "a removal whose name another touched file already declared at the base",
            files: [
                { path: A, base: `${KEEP}\n${MOVED}`, head: KEEP },
                {
                    path: B,
                    base: `export const b = 1;\n${MOVED}`,
                    head: `export const b = 2;\n${MOVED}`,
                },
            ],
        },
        {
            case: "a reordering",
            files: [{ path: A, base: `${KEEP}\n${MOVED}`, head: `${MOVED}\n${KEEP}` }],
        },
        { case: "an added file", files: [{ path: B, head: MOVED }] },
    ])("keeps $case", ({ files }) => {
        expect(moveOnly(files)).toEqual([]);
    });

    it("skips a variable list only when each of its names reappears", () => {
        const base = "export const a = 1, b = 2;\n";
        expect(
            moveOnly([
                { path: A, base, head: "" },
                { path: B, head: "export const a = 1;\n" },
            ]),
        ).toEqual([]);
        expect(
            moveOnly([
                { path: A, base, head: "" },
                { path: B, head: "export const a = 1;\nexport const b = 2;\n" },
            ]),
        ).toEqual([A]);
    });
});

describe("scripts to compare", () => {
    it.each<{ case: string; change: FileChange; expected: ReturnType<typeof scriptsToCompare> }>([
        {
            case: "a modified script",
            change: { kind: "modified", path: A },
            expected: [{ path: A, basePath: A }],
        },
        {
            case: "a renamed script, at its previous path at the base",
            change: { kind: "renamed", previousPath: A, path: RENAMED_A },
            expected: [{ path: RENAMED_A, basePath: A }],
        },
        {
            case: "an added script, at the head only",
            change: { kind: "added", path: B },
            expected: [{ path: B }],
        },
        { case: "a deleted script", change: { kind: "deleted", path: A }, expected: [] },
        {
            case: "a JSON file",
            change: { kind: "modified", path: "libs/core/src/protocol.json" },
            expected: [],
        },
        {
            case: "a Kotlin file",
            change: { kind: "modified", path: "apps/intellij/src/main/kotlin/A.kt" },
            expected: [],
        },
    ])("reads $case", ({ change, expected }) => {
        expect(scriptsToCompare([change])).toEqual(expected);
    });
});
