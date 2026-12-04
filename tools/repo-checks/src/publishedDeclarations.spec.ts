import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { matchesGlobs } from "../../../.github/scripts/glob.mjs";
import {
    declarationRollupOptions,
    emittedDeclarationPaths,
    publishedDeclarationFiles,
    strictDeclarationErrors,
    withoutAmbientModules,
} from "../../../.github/scripts/published-declarations.mjs";

const REPO_ROOT = resolve(__dirname, "../../..");

const workspace = mkdtempSync(join(tmpdir(), "published-declarations-"));
const untypedLibrary = join(workspace, "node_modules", "untyped-lib");
mkdirSync(untypedLibrary, { recursive: true });
writeFileSync(
    join(untypedLibrary, "package.json"),
    '{ "name": "untyped-lib", "main": "index.js" }',
);
writeFileSync(join(untypedLibrary, "index.js"), "export const value = 1;\n");

afterAll(() => rmSync(workspace, { recursive: true, force: true }));

let fileCount = 0;
function declarationFile(content: string): string {
    const path = join(workspace, `entry${fileCount++}.d.ts`);
    writeFileSync(path, content);
    return path;
}

// Each case builds a program with the DOM lib.
describe("strictDeclarationErrors", { timeout: 60_000 }, () => {
    it("accepts declarations a strict consumer compiles", () => {
        const entry = declarationFile(
            "export declare class NoModelerError extends Error {\n    constructor();\n}\n" +
                'export declare const SURFACE_MODES: readonly ("view" | "design")[];\n',
        );

        expect(strictDeclarationErrors([entry])).toEqual([]);
    });

    it.each([
        {
            shape: "a constructor body",
            code: "TS1183",
            content:
                "export declare class NoModelerError extends Error {\n" +
                '    constructor() {\n        super("Modeler is not initialized!");\n    }\n}\n',
        },
        {
            shape: "a function body",
            code: "TS1183",
            content: "export declare function leaked(): void {\n    return;\n}\n",
        },
        {
            shape: "an async ambient function",
            code: "TS1040",
            content: "export declare async function load(): Promise<void>;\n",
        },
        {
            shape: "an array initializer",
            code: "TS1039",
            content:
                'export declare const SURFACE_MODES: readonly string[] = ["view", "design"];\n',
        },
        {
            shape: "an augmentation of an untyped module",
            code: "TS2665",
            content:
                'export { };\ndeclare module "untyped-lib" {\n    export const value: number;\n}\n',
        },
        {
            shape: "an implicit any in an augmentation",
            code: "TS7005",
            content: 'export { };\ndeclare module "untyped-lib" {\n    export const value;\n}\n',
        },
        {
            shape: "a name the roll-up does not declare",
            code: "TS2304",
            content: "export declare function onFormatted(listener: () => void): Disposer;\n",
        },
    ])("rejects $shape with $code", ({ code, content }) => {
        const entry = declarationFile(content);

        const errors = strictDeclarationErrors([entry]);

        expect(errors).toHaveLength(1);
        expect(errors[0]).toContain(`error ${code}:`);
    });

    it("checks each entry on its own", () => {
        const globalDeclaring = declarationFile(
            "export { };\ndeclare global {\n    type Disposer = () => void;\n}\n",
        );
        const globalUsing = declarationFile(
            "export declare function onFormatted(listener: () => void): Disposer;\n",
        );

        const errors = strictDeclarationErrors([globalDeclaring, globalUsing]);

        expect(errors).toHaveLength(1);
        expect(errors[0]).toContain("error TS2304: Cannot find name 'Disposer'.");
    });
});

describe("withoutAmbientModules", () => {
    it("drops each ambient module with its comment and keeps the roll-up", () => {
        const rollUp =
            "export declare function createModeler(): void;\n\nexport { }\n\n" +
            "/** Shim for an untyped dependency. */\n" +
            'declare module "bpmnlint" {\n    export class Linter {}\n}\n\n' +
            "declare module 'bpmn-moddle' {\n    export const BpmnModdle: unknown;\n}\n";

        expect(withoutAmbientModules(rollUp)).toBe(
            "export declare function createModeler(): void;\n\nexport { }\n",
        );
    });

    it.each([
        ["a roll-up without ambient modules", "export declare function createModeler(): void;\n"],
        ["a namespace", "export declare namespace Modeler {\n    const version: string;\n}\n"],
        ["a global augmentation", "export { };\ndeclare global {\n    interface Window {}\n}\n"],
    ])("leaves %s as it is", (_, declarations) => {
        expect(withoutAmbientModules(declarations)).toBe(declarations);
    });
});

function packageFixture(repoName: string): { repoRoot: string; packageRoot: string } {
    const repoRoot = join(workspace, repoName);
    const packageRoot = join(repoRoot, "packages", "bpmn-modeler");
    mkdirSync(packageRoot, { recursive: true });
    writeFileSync(
        join(repoRoot, "tsconfig.base.json"),
        JSON.stringify({
            compilerOptions: {
                paths: {
                    "@miragon/bpmn-modeler-types": ["./libs/modeler-types/src/index.ts"],
                    "@miragon/bpmn-modeler-types/domain": ["./libs/modeler-types/src/domain.ts"],
                    "@miragon/bpmn-modeler-shared": ["./libs/shared/src/index.ts"],
                },
            },
        }),
    );
    writeFileSync(
        join(packageRoot, "tsconfig.lib.json"),
        JSON.stringify({ extends: "../../tsconfig.base.json", include: ["src"] }),
    );
    return { repoRoot, packageRoot };
}

const MODELER_TYPES = {
    name: "@miragon/bpmn-modeler-types",
    sourceRoot: "../../libs/modeler-types/src",
};

describe("emittedDeclarationPaths", () => {
    it("points each tsconfig path of an inlined library, and its subpaths, at the emitted declarations", () => {
        const { repoRoot, packageRoot } = packageFixture("paths-repo");
        const emittedRoot = join(packageRoot, "dist", "libs", "modeler-types", "src");

        expect(
            emittedDeclarationPaths({
                tsconfigPath: join(packageRoot, "tsconfig.lib.json"),
                packageRoot,
                outDir: join(packageRoot, "dist"),
                entryRoot: repoRoot,
                inlinedLibraries: [MODELER_TYPES],
            }),
        ).toEqual({
            "@miragon/bpmn-modeler-types/*": [join(emittedRoot, "*")],
            "@miragon/bpmn-modeler-types": [join(emittedRoot, "index")],
            "@miragon/bpmn-modeler-types/domain": [join(emittedRoot, "domain")],
        });
    });
});

describe("declarationRollupOptions", () => {
    const { repoRoot, packageRoot } = packageFixture("rollup-repo");
    const entryDeclaration = join(packageRoot, "dist", "index.d.ts");
    const options = declarationRollupOptions({
        packageRoot,
        entryDeclarations: [entryDeclaration],
        inlinedLibraries: [MODELER_TYPES],
    });
    const rollUp =
        "export declare function createModeler(): void;\n\nexport { }\n\n" +
        'declare module "bpmnlint" {\n    export class Linter {}\n}\n';

    it("inlines each library from the declarations tsc emits for it", () => {
        expect(options.bundleTypes.bundledPackages).toEqual([MODELER_TYPES.name]);
        expect(options.bundleTypes.extractorConfig.compiler.overrideTsconfig).toEqual({
            compilerOptions: {
                paths: emittedDeclarationPaths({
                    tsconfigPath: join(packageRoot, "tsconfig.lib.json"),
                    packageRoot,
                    outDir: join(packageRoot, "dist"),
                    entryRoot: repoRoot,
                    inlinedLibraries: [MODELER_TYPES],
                }),
            },
        });
    });

    it("drops the ambient modules from an entry declaration", () => {
        expect(options.beforeWriteFile(entryDeclaration, rollUp)).toEqual({
            content: "export declare function createModeler(): void;\n\nexport { }\n",
        });
    });

    it("leaves every other declaration file as tsc emitted it", () => {
        expect(
            options.beforeWriteFile(join(packageRoot, "dist", "chunk.d.ts"), rollUp),
        ).toBeUndefined();
    });
});

describe.each(["bpmn-modeler", "dmn-modeler"])("the %s declaration build", (packageName) => {
    const packageRoot = join(REPO_ROOT, "packages", packageName);

    it("roots the source of every inlined library", () => {
        const { include } = JSON.parse(
            readFileSync(join(packageRoot, "tsconfig.lib.json"), "utf8"),
        ) as { include: string[] };
        const inlinedLibraries = JSON.parse(
            readFileSync(join(packageRoot, "inlined-libraries.json"), "utf8"),
        ) as { sourceRoot: string }[];

        expect(include).toEqual(["src", ...inlinedLibraries.map(({ sourceRoot }) => sourceRoot)]);
    });

    it("runs in CI when the roll-up rules change", () => {
        const { targets } = JSON.parse(
            readFileSync(join(REPO_ROOT, ".github", "vitest-targets.json"), "utf8"),
        ) as { targets: Record<string, { paths: string[] }> };

        expect(
            matchesGlobs(targets[packageName].paths, ".github/scripts/published-declarations.mjs"),
        ).toBe(true);
    });
});

describe("publishedDeclarationFiles", () => {
    it("lists the types of every export and skips the style sheets", () => {
        const packageRoot = join(workspace, "package");
        mkdirSync(packageRoot);
        writeFileSync(
            join(packageRoot, "package.json"),
            JSON.stringify({
                exports: {
                    ".": { types: "./dist/index.d.ts", import: "./dist/index.js" },
                    "./diff": { types: "./dist/diff.d.ts", import: "./dist/diff.js" },
                    "./styles.css": "./dist/styles.css",
                    "./package.json": "./package.json",
                },
            }),
        );

        expect(publishedDeclarationFiles(packageRoot)).toEqual([
            join(packageRoot, "dist/index.d.ts"),
            join(packageRoot, "dist/diff.d.ts"),
        ]);
    });
});
