import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";
import ts from "typescript";
import type { UserConfig } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { workspaceAliases } from "../../../vitest.shared";
import themesConfig from "../vite.themes.config.mjs";
import kernelCssConfig from "../vite.kernel-css.config.mjs";
import viewerCssConfig from "../vite.viewer-css.config.mjs";
import { STRICT_CONSUMER_OPTIONS as PUBLISHED_DECLARATIONS_CONSUMER } from "../../../.github/scripts/published-declarations.mjs";
import { checkConsumerTypes, STRICT_CONSUMER_OPTIONS } from "../scripts/check-consumer-types.mjs";
import { checkDts } from "../scripts/check-dts.mjs";
import { checkExternals, collectModuleSpecifiers } from "../scripts/check-externals.mjs";
import { checkInlinedPeers } from "../scripts/check-inlined-peers.mjs";
import { designPureViolations } from "../scripts/check-design-pure-entry.mjs";
import { FEATURE_ENTRY_FILES, featureReachViolations } from "../scripts/check-feature-reach.mjs";
import { lintFreeViolations } from "../scripts/check-lint-free-entry.mjs";
import { modePureViolations } from "../scripts/check-mode-pure-entry.mjs";
import {
    PLUGIN_FREE_ENTRY_FILES,
    pluginsFreeViolations,
} from "../scripts/check-plugins-free-entry.mjs";
import type { ReachChunk } from "../scripts/chunkReach.mjs";
import {
    featureLibraryDirs,
    missingViewerSurfaceControls,
    modulesOutsideViewerSurface,
} from "../scripts/check-viewer-surface-bundle.mjs";
import { EDITOR_SHEET_ORDER } from "../scripts/editorSheetOrder.mjs";
import {
    distName,
    factoryFileOf,
    PUBLISHED_ENTRIES,
    PUBLISHED_STYLESHEETS,
    sourcePath,
} from "../scripts/publishedEntries.mjs";
import { sheetsWithRules } from "../scripts/sheetsWithRules.mjs";
import { COVERED_THROUGH } from "./testing/featureCatalog";

const requireFromPackage = createRequire(__filename);

const temporaryDirectories: string[] = [];

function temporaryDirectory(): string {
    const directory = mkdtempSync(join(tmpdir(), "bpmn-modeler-guard-"));
    temporaryDirectories.push(directory);
    return directory;
}

function writeJson(path: string, value: unknown): void {
    writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

afterEach(() => {
    for (const directory of temporaryDirectories.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

describe("emitted external dependency guard", () => {
    it("parses imports without matching misleading comments or strings", () => {
        const source = `
            import main from "declared/subpath";
            import scoped from "@scope/declared/feature";
            export { value } from "declared/re-export";
            const lazy = import("declared/lazy");
            const commonJs = require("declared/commonjs");
            import fs from "node:fs";
            import promises from "fs/promises";
            // import ignored from "comment-only";
            const prose = 'require("string-only") and import("also-string-only")';
        `;

        expect(collectModuleSpecifiers(source)).toEqual([
            "declared/subpath",
            "@scope/declared/feature",
            "declared/re-export",
            "declared/lazy",
            "declared/commonjs",
            "node:fs",
            "fs/promises",
        ]);
    });

    it("accepts declared package subpaths and Node builtins", () => {
        const root = temporaryDirectory();
        const distDir = join(root, "dist");
        mkdirSync(join(distDir, "chunks"), { recursive: true });
        writeFileSync(
            join(distDir, "index.js"),
            'import "declared/subpath"; export * from "@scope/declared/feature";',
        );
        writeFileSync(
            join(distDir, "chunks", "lazy.js"),
            'import("declared/lazy"); require("fs/promises"); import "node:path";',
        );
        const manifestPath = join(root, "package.json");
        writeJson(manifestPath, {
            dependencies: { "declared": "1.0.0", "@scope/declared": "1.0.0" },
        });

        expect(checkExternals({ distDir, manifestPath })).toEqual({ checkedFiles: 2 });
    });

    it("rejects an undeclared dependency in a nested chunk", () => {
        const root = temporaryDirectory();
        const distDir = join(root, "dist");
        mkdirSync(join(distDir, "chunks", "nested"), { recursive: true });
        writeFileSync(join(distDir, "index.js"), 'import "declared";');
        writeFileSync(join(distDir, "chunks", "nested", "lazy.js"), 'import("missing/subpath");');
        const manifestPath = join(root, "package.json");
        writeJson(manifestPath, { dependencies: { declared: "1.0.0" } });

        expect(() => checkExternals({ distDir, manifestPath })).toThrow(
            /chunks[/\\]nested[/\\]lazy\.js: missing\/subpath \(missing\)/,
        );
    });

    it("does not accept dependencies declared only as peers or dev dependencies", () => {
        const root = temporaryDirectory();
        const distDir = join(root, "dist");
        mkdirSync(distDir);
        writeFileSync(join(distDir, "index.js"), 'import "peer-only"; import "dev-only/subpath";');
        const manifestPath = join(root, "package.json");
        writeJson(manifestPath, {
            peerDependencies: { "peer-only": "1.0.0" },
            devDependencies: { "dev-only": "1.0.0" },
        });

        expect(() => checkExternals({ distDir, manifestPath })).toThrow(/peer-only/);
        expect(() => checkExternals({ distDir, manifestPath })).toThrow(/dev-only\/subpath/);
    });

    it("rejects missing build output", () => {
        const root = temporaryDirectory();
        const manifestPath = join(root, "package.json");
        writeJson(manifestPath, { dependencies: {} });

        expect(() => checkExternals({ distDir: join(root, "dist"), manifestPath })).toThrow(
            /build output is missing/,
        );
    });
});

// Each case builds a full TypeScript program over lib.dom; CI runners take 3-5 s.
describe("consumer type-check guard", { timeout: 30_000 }, () => {
    const FIXTURE = {
        "consumer.ts": `
            import { createModeler } from "@miragon/bpmn-modeler";

            export async function use(canvas: HTMLElement): Promise<void> {
                const modeler = await createModeler(canvas, { engine: "c7" });
                modeler.destroy();
            }
        `,
    };

    function fakeInstall(indexDts: string): string {
        const consumerDir = temporaryDirectory();
        const packageDir = join(consumerDir, "node_modules", "@miragon", "bpmn-modeler");
        mkdirSync(packageDir, { recursive: true });
        writeJson(join(packageDir, "package.json"), {
            name: "@miragon/bpmn-modeler",
            version: "0.0.0-test",
            type: "module",
            exports: { ".": { types: "./index.d.ts", import: "./index.js" } },
        });
        writeFileSync(join(packageDir, "index.d.ts"), indexDts);
        return consumerDir;
    }

    // The packed smoke copies this script alone, so it keeps its own copy of the options.
    it("compiles with the consumer options check:strict-dts uses", () => {
        expect(STRICT_CONSUMER_OPTIONS).toEqual(PUBLISHED_DECLARATIONS_CONSUMER);
    });

    it("accepts declarations matching the consumer program", () => {
        const consumerDir = fakeInstall(
            "export declare function createModeler(\n" +
                "    container: HTMLElement,\n" +
                '    options: { engine: "c7" | "c8" },\n' +
                "): Promise<{ destroy(): void }>;\n",
        );

        expect(checkConsumerTypes({ consumerDir, fixtures: FIXTURE })).toEqual({
            checkedFixtures: 1,
        });
    });

    it("rejects declarations a consumer with skipLibCheck: false cannot compile", () => {
        const consumerDir = fakeInstall(
            "export declare function createModeler(\n" +
                "    container: HTMLElement,\n" +
                '    options: { engine: "c7" | "c8" },\n' +
                "): Promise<{ destroy(): void }>;\n" +
                "export declare class NoModelerError extends Error {\n" +
                '    constructor() { super("Modeler is not initialized!"); }\n' +
                "}\n",
        );

        expect(() => checkConsumerTypes({ consumerDir, fixtures: FIXTURE })).toThrow(/TS1183/);
    });

    it("leaves an error in a dependency's declarations to that dependency", () => {
        const consumerDir = fakeInstall(
            'import type { Handle } from "broken-dependency";\n' +
                "export declare function createModeler(\n" +
                "    container: HTMLElement,\n" +
                '    options: { engine: "c7" | "c8" },\n' +
                "): Promise<Handle>;\n",
        );
        const dependencyDir = join(consumerDir, "node_modules", "broken-dependency");
        mkdirSync(dependencyDir, { recursive: true });
        writeJson(join(dependencyDir, "package.json"), {
            name: "broken-dependency",
            types: "./index.d.ts",
        });
        writeFileSync(
            join(dependencyDir, "index.d.ts"),
            'type Missing = import("undeclared-module").Thing;\n' +
                "export interface Handle { destroy(): void; }\n",
        );

        expect(checkConsumerTypes({ consumerDir, fixtures: FIXTURE })).toEqual({
            checkedFixtures: 1,
        });
    });

    it("rejects declarations with a broken factory arity", () => {
        const consumerDir = fakeInstall(
            "export declare function createModeler(\n" +
                "    container: HTMLElement,\n" +
                "): Promise<{ destroy(): void }>;\n",
        );

        expect(() => checkConsumerTypes({ consumerDir, fixtures: FIXTURE })).toThrow(
            /consumer program failed to type-check/,
        );
    });
});

describe("declaration roll-up guard", () => {
    function dtsFixture(indexDts: string): { distDir: string; configPath: string } {
        const root = temporaryDirectory();
        const distDir = join(root, "dist");
        mkdirSync(distDir);
        writeFileSync(join(distDir, "index.d.ts"), indexDts);
        const configPath = join(root, "inlined-libraries.json");
        writeJson(configPath, [
            { name: "@miragon/bpmn-modeler-layout", sourceRoot: "libs/bpmn-layout/src" },
        ]);
        return { distDir, configPath };
    }

    it("checks every inlined library named in the build config", () => {
        const { distDir, configPath } = dtsFixture("export declare const value: number;\n");

        expect(checkDts({ distDir, configPath, entries: ["index.d.ts"] })).toEqual({
            checkedEntries: 1,
            privateLibs: 1,
        });
    });

    it("rejects a config-listed lib import the hand-kept list used to miss", () => {
        const { distDir, configPath } = dtsFixture(
            'import { layout } from "@miragon/bpmn-modeler-layout";\n' +
                "export declare function format(): ReturnType<typeof layout>;\n",
        );

        expect(() => checkDts({ distDir, configPath, entries: ["index.d.ts"] })).toThrow(
            /leaked private-lib import: @miragon\/bpmn-modeler-layout/,
        );
    });

    it("rejects a leaked protocol symbol", () => {
        const { distDir, configPath } = dtsFixture("export declare const api: HostApi;\n");

        expect(() => checkDts({ distDir, configPath, entries: ["index.d.ts"] })).toThrow(
            /leaked protocol symbols: HostApi/,
        );
    });

    it("rejects a kernel surface type, which stays unpublished", () => {
        const { distDir, configPath } = dtsFixture(
            "declare interface EditingSurface {}\n" +
                "export declare function over(surface: EditingSurface): void;\n",
        );

        expect(() => checkDts({ distDir, configPath, entries: ["index.d.ts"] })).toThrow(
            /leaked kernel types: EditingSurface/,
        );
    });

    it("rejects the mode session over kernel surfaces in /mode, which stays in /kernel", () => {
        const { distDir, configPath } = dtsFixture("export {};\n");
        writeFileSync(
            join(distDir, "mode.d.ts"),
            "declare interface SurfaceModeSession {}\n" +
                "export declare function open(): Promise<SurfaceModeSession>;\n",
        );

        expect(() => checkDts({ distDir, configPath, entries: ["mode.d.ts"] })).toThrow(
            /leaked kernel types: SurfaceModeSession$/,
        );
    });

    it("reads the unpublished names from the kernel's own files, so a new one is covered", () => {
        const { distDir, configPath } = dtsFixture(
            "declare interface NewSurfaceOptions_2 {}\n" +
                "export declare function build(options: NewSurfaceOptions_2): void;\n",
        );
        const kernelSource = join(temporaryDirectory(), "newSurface.ts");
        writeFileSync(
            kernelSource,
            "export interface NewSurfaceOptions {}\nexport type NewSurface = object;\n",
        );

        expect(() =>
            checkDts({
                distDir,
                configPath,
                entries: ["index.d.ts"],
                kernelTypeSources: [kernelSource],
            }),
        ).toThrow(/leaked kernel types: NewSurfaceOptions$/);
    });

    describe("per entry", () => {
        const FEATURE_DTS =
            "/** @experimental */\nexport declare function feature(): BpmnFeature;\n";

        function entryFixture(fileName: string): { distDir: string; configPath: string } {
            const fixture = dtsFixture("export {};\n");
            mkdirSync(join(fixture.distDir, "features"));
            writeFileSync(join(fixture.distDir, fileName), FEATURE_DTS);
            return fixture;
        }

        it.each(["kernel.d.ts", "features/minimap.d.ts"])(
            "allows the kernel types in %s",
            (fileName) => {
                const { distDir, configPath } = entryFixture(fileName);

                expect(() => checkDts({ distDir, configPath, entries: [fileName] })).not.toThrow();
            },
        );

        it.each(["design.d.ts", "mode.d.ts", "plugins.d.ts"])(
            "rejects the kernel types in %s",
            (fileName) => {
                const { distDir, configPath } = entryFixture(fileName);

                expect(() => checkDts({ distDir, configPath, entries: [fileName] })).toThrow(
                    `dist/${fileName} leaks private surface:\n  leaked kernel types: BpmnFeature`,
                );
            },
        );

        it("rejects the kernel's DI slot types in a preset", () => {
            const { distDir, configPath } = dtsFixture(
                "declare type SurfaceRoots = readonly HTMLElement[];\n" +
                    "export declare function roots(): SurfaceRoots;\n",
            );

            expect(() => checkDts({ distDir, configPath, entries: ["index.d.ts"] })).toThrow(
                /leaked kernel types: SurfaceRoots$/,
            );
        });
    });

    describe("experimental tag", () => {
        function experimentalFixture(
            fileName: string,
            dts: string,
            indexDts = "export {};\n",
        ): { distDir: string; configPath: string } {
            const fixture = dtsFixture(indexDts);
            mkdirSync(join(fixture.distDir, "features"));
            writeFileSync(join(fixture.distDir, fileName), dts);
            return fixture;
        }

        it.each(["kernel.d.ts", "features/layout.d.ts"])(
            "rejects an export without @experimental in %s",
            (fileName) => {
                const { distDir, configPath } = experimentalFixture(
                    fileName,
                    "/** @experimental */\nexport declare function layout(): void;\n" +
                        "/** Formats the diagram. */\nexport declare interface LayoutFeature {}\n" +
                        'export declare const LAYOUT = "layout";\n',
                );

                expect(() => checkDts({ distDir, configPath, entries: [fileName] })).toThrow(
                    `dist/${fileName} leaks private surface:\n` +
                        "  untagged experimental exports: LayoutFeature, LAYOUT",
                );
            },
        );

        it("needs no tag on a semver entry's export", () => {
            const { distDir, configPath } = dtsFixture("export declare function stable(): void;\n");

            expect(() => checkDts({ distDir, configPath, entries: ["index.d.ts"] })).not.toThrow();
        });

        it("needs no tag on a name a semver entry exports too, so the root's stays untagged", () => {
            const { distDir, configPath } = experimentalFixture(
                "kernel.d.ts",
                'export declare type ThemeMode = "light" | "dark";\n',
                'export declare type ThemeMode = "light" | "dark";\n',
            );

            expect(() =>
                checkDts({ distDir, configPath, entries: ["index.d.ts", "kernel.d.ts"] }),
            ).not.toThrow();
        });

        it("needs no tag on a declaration the roll-up carries but does not export", () => {
            const { distDir, configPath } = experimentalFixture(
                "features/layout.d.ts",
                "declare interface LayoutOutcome {}\n" +
                    "/** @experimental */\nexport declare function layout(): LayoutOutcome;\n",
            );

            expect(() =>
                checkDts({ distDir, configPath, entries: ["features/layout.d.ts"] }),
            ).not.toThrow();
        });

        it("reads the tag of an export list's local declaration", () => {
            const { distDir, configPath } = experimentalFixture(
                "kernel.d.ts",
                '/** @experimental */\ndeclare const SURFACE_ROOTS_2 = "surfaceRoots";\n' +
                    'declare const DEBOUNCE_INPUT_2 = "debounceInput";\n' +
                    "export { SURFACE_ROOTS_2 as SURFACE_ROOTS, DEBOUNCE_INPUT_2 as DEBOUNCE_INPUT };\n",
            );

            expect(() => checkDts({ distDir, configPath, entries: ["kernel.d.ts"] })).toThrow(
                /untagged experimental exports: DEBOUNCE_INPUT$/,
            );
        });

        it("rejects a re-export of an imported name, whose tag the entry cannot carry", () => {
            const { distDir, configPath } = experimentalFixture(
                "kernel.d.ts",
                "import { default as Modeler } from 'bpmn-js/lib/Modeler';\nexport { Modeler };\n",
            );

            expect(() => checkDts({ distDir, configPath, entries: ["kernel.d.ts"] })).toThrow(
                /untagged experimental exports: Modeler$/,
            );
        });

        it.each([
            [
                "first",
                "/** @experimental */\nexport declare function build(a: string): string;\n" +
                    "export declare function build(a: number): number;\n",
            ],
            [
                "second",
                "export declare function build(a: string): string;\n" +
                    "/** @experimental */\nexport declare function build(a: number): number;\n",
            ],
        ])("counts the tag on an overloaded function's %s signature for all of them", (_, dts) => {
            const { distDir, configPath } = experimentalFixture("kernel.d.ts", dts);

            expect(() => checkDts({ distDir, configPath, entries: ["kernel.d.ts"] })).not.toThrow();
        });

        it.each(["@deprecated", "@internal", "@experimentalish"])(
            "does not count %s as @experimental",
            (tag) => {
                const { distDir, configPath } = experimentalFixture(
                    "kernel.d.ts",
                    `/** ${tag} */\nexport declare const LAYOUT = "layout";\n`,
                );

                expect(() => checkDts({ distDir, configPath, entries: ["kernel.d.ts"] })).toThrow(
                    /untagged experimental exports: LAYOUT$/,
                );
            },
        );

        it.each([
            ["export *", 'export * from "./layout";\n', 'export * from "./layout"'],
            [
                "export * as",
                'export * as layout from "./layout";\n',
                'export * as layout from "./layout"',
            ],
            [
                "export default",
                "/** @experimental */\ndeclare const layout = 1;\nexport default layout;\n",
                "export default layout",
            ],
            [
                "a tagged export default declaration",
                "/** @experimental */\nexport default function layout(): void;\n",
                "export default layout",
            ],
            [
                "export =",
                "/** @experimental */\ndeclare const layout = 1;\nexport = layout;\n",
                "export = layout",
            ],
        ])("rejects %s in an experimental entry", (_, dts, form) => {
            for (const fileName of ["kernel.d.ts", "features/layout.d.ts"]) {
                const { distDir, configPath } = experimentalFixture(fileName, dts);

                expect(() => checkDts({ distDir, configPath, entries: [fileName] })).toThrow(
                    `dist/${fileName} leaks private surface:\n` +
                        `  export forms an experimental entry may not use: ${form}`,
                );
            }
        });

        it("lets a semver entry use export *", () => {
            const { distDir, configPath } = dtsFixture('export * from "./stable";\n');

            expect(() => checkDts({ distDir, configPath, entries: ["index.d.ts"] })).not.toThrow();
        });

        it("counts only a JSDoc tag, not one in a line comment or another declaration's doc", () => {
            const { distDir, configPath } = experimentalFixture(
                "kernel.d.ts",
                "// @experimental\nexport declare const A = 1;\n" +
                    "/** @experimental */\ndeclare const B = 2;\nexport declare const C = 3;\n",
            );

            expect(() => checkDts({ distDir, configPath, entries: ["kernel.d.ts"] })).toThrow(
                /untagged experimental exports: A, C$/,
            );
        });
    });

    it.each([
        ["a class", "export class SurfaceSlot {}\n"],
        ["an abstract class", "export abstract class SurfaceSlot {}\n"],
        ["an enum", "export enum SurfaceSlot { Canvas }\n"],
        ["a const enum", "export const enum SurfaceSlot { Canvas }\n"],
        ["a default class", "export default class SurfaceSlot {}\n"],
        ["a declared class", "export declare class SurfaceSlot {}\n"],
        ["a class below its doc comment", "/** A slot. */\nexport class SurfaceSlot {}\n"],
    ])("rejects a kernel source that exports %s", (_kind, source) => {
        const { distDir, configPath } = dtsFixture("export {};\n");
        const kernelSource = join(temporaryDirectory(), "surfaceSlot.ts");
        writeFileSync(kernelSource, source);

        expect(() =>
            checkDts({
                distDir,
                configPath,
                entries: ["index.d.ts"],
                kernelTypeSources: [kernelSource],
            }),
        ).toThrow(`${kernelSource} exports SurfaceSlot as a class or enum`);
    });

    it("passes a published handle type whose name starts like a kernel type's", () => {
        const { distDir, configPath } = dtsFixture(
            "export declare interface BpmnSurfaceHandle {}\n",
        );

        expect(() => checkDts({ distDir, configPath, entries: ["index.d.ts"] })).not.toThrow();
    });

    it("ignores backtick-quoted prose mentions of a private lib", () => {
        const { distDir, configPath } = dtsFixture(
            "/** Inlined from `@miragon/bpmn-modeler-layout`. */\n" +
                "export declare const value: number;\n",
        );

        expect(() => checkDts({ distDir, configPath, entries: ["index.d.ts"] })).not.toThrow();
    });

    it("rejects a missing build output", () => {
        const { configPath } = dtsFixture("export {};\n");

        expect(() =>
            checkDts({
                distDir: join(temporaryDirectory(), "dist"),
                configPath,
                entries: ["index.d.ts"],
            }),
        ).toThrow(/not found — run the lib build first/);
    });

    // unplugin-dts hands API Extractor the base config's `paths` without rebasing them, so they
    // miss and node resolution decides. A subpath it cannot resolve stays an import in the roll-up,
    // and a value import carries its types as far as a type-only one does.
    it("resolves each inlined library subpath through that library's exports map", () => {
        const unresolved = rolledUpSourceFiles().flatMap((file) =>
            bindingModuleSpecifiers(file)
                .flatMap((specifier) => {
                    const library = INLINED_LIBRARIES.find(({ name }) =>
                        specifier.startsWith(`${name}/`),
                    );
                    return library ? [{ specifier, library }] : [];
                })
                .filter(
                    ({ specifier, library }) =>
                        !library.declaresExports ||
                        ts.resolveModuleName(specifier, file, NODE_RESOLUTION, ts.sys)
                            .resolvedModule === undefined,
                )
                .map(({ specifier }) => `${relative(PACKAGE_ROOT, file)} → ${specifier}`),
        );

        expect(unresolved).toEqual([]);
        // It parses every source file the roll-ups reach, which outgrows the default on CI.
    }, 30_000);
});

const PACKAGE_ROOT = join(__dirname, "..");

const INLINED_LIBRARIES = (
    JSON.parse(readFileSync(join(PACKAGE_ROOT, "inlined-libraries.json"), "utf8")) as {
        name: string;
        sourceRoot: string;
    }[]
).map(({ name, sourceRoot }) => {
    const sourceDir = join(PACKAGE_ROOT, sourceRoot);
    const manifest = JSON.parse(readFileSync(join(sourceDir, "../package.json"), "utf8")) as {
        exports?: unknown;
    };
    return { name, sourceDir, declaresExports: manifest.exports !== undefined };
});

const NODE_RESOLUTION: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
};

function rolledUpSourceFiles(): string[] {
    return [__dirname, ...INLINED_LIBRARIES.map(({ sourceDir }) => sourceDir)].flatMap((dir) =>
        (readdirSync(dir, { recursive: true }) as string[])
            .filter((path) => /\.tsx?$/.test(path) && !/\.(spec|test)\.tsx?$/.test(path))
            .map((path) => join(dir, path)),
    );
}

// A bare side-effect import binds nothing, so no declaration can carry it.
function bindingModuleSpecifiers(file: string): string[] {
    const specifiers: string[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) && node.importClause) {
            specifiers.push((node.moduleSpecifier as ts.StringLiteral).text);
        } else if (
            ts.isExportDeclaration(node) &&
            node.moduleSpecifier &&
            ts.isStringLiteral(node.moduleSpecifier)
        ) {
            specifiers.push(node.moduleSpecifier.text);
        } else if (
            ts.isImportTypeNode(node) &&
            ts.isLiteralTypeNode(node.argument) &&
            ts.isStringLiteral(node.argument.literal)
        ) {
            specifiers.push(node.argument.literal.text);
        } else if (
            ts.isCallExpression(node) &&
            node.expression.kind === ts.SyntaxKind.ImportKeyword &&
            node.arguments[0] !== undefined &&
            ts.isStringLiteral(node.arguments[0])
        ) {
            specifiers.push(node.arguments[0].text);
        }
        ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true));
    return specifiers;
}

describe("inlined library peer guard", () => {
    it("rejects a peer absent from published runtime dependencies", () => {
        const packageRoot = temporaryDirectory();
        mkdirSync(join(packageRoot, "libs", "inline", "src"), { recursive: true });
        writeJson(join(packageRoot, "libs", "inline", "package.json"), {
            name: "@example/inline",
            peerDependencies: { "runtime-peer": "1.0.0" },
        });
        writeJson(join(packageRoot, "inlined-libraries.json"), [
            { name: "@example/inline", sourceRoot: "libs/inline/src" },
        ]);
        writeJson(join(packageRoot, "package.json"), {
            devDependencies: { "runtime-peer": "1.0.0" },
        });

        expect(() => checkInlinedPeers({ packageRoot })).toThrow(
            /@example\/inline requires runtime-peer/,
        );
    });

    it("accepts peers present in published runtime dependencies", () => {
        const packageRoot = temporaryDirectory();
        mkdirSync(join(packageRoot, "libs", "inline", "src"), { recursive: true });
        writeJson(join(packageRoot, "libs", "inline", "package.json"), {
            name: "@example/inline",
            peerDependencies: { "runtime-peer": "1.0.0" },
        });
        writeJson(join(packageRoot, "inlined-libraries.json"), [
            { name: "@example/inline", sourceRoot: "libs/inline/src" },
        ]);
        writeJson(join(packageRoot, "package.json"), {
            dependencies: { "runtime-peer": "2.0.0" },
        });

        expect(checkInlinedPeers({ packageRoot })).toEqual({ checkedLibraries: 1 });
    });

    it("rejects a lib runtime dependency absent from published runtime dependencies", () => {
        const packageRoot = temporaryDirectory();
        mkdirSync(join(packageRoot, "libs", "inline", "src"), { recursive: true });
        writeJson(join(packageRoot, "libs", "inline", "package.json"), {
            name: "@example/inline",
            dependencies: { "runtime-dep": "1.0.0" },
        });
        writeJson(join(packageRoot, "inlined-libraries.json"), [
            { name: "@example/inline", sourceRoot: "libs/inline/src" },
        ]);
        writeJson(join(packageRoot, "package.json"), {
            devDependencies: { "runtime-dep": "1.0.0" },
        });

        expect(() => checkInlinedPeers({ packageRoot })).toThrow(
            /runtime dependencies must be published runtime dependencies or themselves inlined libraries:\n {2}- @example\/inline depends on runtime-dep/,
        );
    });

    it("accepts a lib depending on another inlined library", () => {
        const packageRoot = temporaryDirectory();
        mkdirSync(join(packageRoot, "libs", "inline", "src"), { recursive: true });
        mkdirSync(join(packageRoot, "libs", "other", "src"), { recursive: true });
        writeJson(join(packageRoot, "libs", "inline", "package.json"), {
            name: "@example/inline",
            dependencies: { "@example/other": "workspace:*", "published-dep": "1.0.0" },
        });
        writeJson(join(packageRoot, "libs", "other", "package.json"), {
            name: "@example/other",
        });
        writeJson(join(packageRoot, "inlined-libraries.json"), [
            { name: "@example/inline", sourceRoot: "libs/inline/src" },
            { name: "@example/other", sourceRoot: "libs/other/src" },
        ]);
        writeJson(join(packageRoot, "package.json"), {
            dependencies: { "published-dep": "1.0.0" },
        });

        expect(checkInlinedPeers({ packageRoot })).toEqual({ checkedLibraries: 2 });
    });
});

describe("check script entry point", () => {
    it("runs its check when invoked by an absolute path through a symlink", () => {
        const linkedPackage = join(temporaryDirectory(), "linked-package");
        symlinkSync(PACKAGE_ROOT, linkedPackage, "dir");

        const run = spawnSync(
            process.execPath,
            [join(linkedPackage, "scripts", "check-inlined-peers.mjs")],
            { encoding: "utf8" },
        );

        // A peer violation is the build check's to report; here only "the check ran" matters.
        expect(`${run.stdout}${run.stderr}`).toMatch(/^check-inlined-peers: /m);
    });
});

function reachChunk(
    fileName: string,
    {
        imports = [],
        dynamicImports = [],
        moduleIds = [],
    }: Partial<Pick<ReachChunk, "imports" | "dynamicImports" | "moduleIds">> = {},
): ReachChunk {
    return { fileName, facadeModuleId: null, imports, dynamicImports, moduleIds };
}

describe("plugins-free entry guard", () => {
    const LOADER = join(PACKAGE_ROOT, "src/plugins/service/loadPlugins.ts");
    const loaderChunk = reachChunk("chunks/loader.js", { moduleIds: [LOADER] });

    function violationsWith(...overrides: ReachChunk[]): string[] {
        const defaults = [
            ...PLUGIN_FREE_ENTRY_FILES.map((file) =>
                reachChunk(file, { imports: ["chunks/shared.js"] }),
            ),
            reachChunk("plugins.js", { imports: ["chunks/shared.js"], moduleIds: [LOADER] }),
            reachChunk("chunks/shared.js", {
                moduleIds: [join(PACKAGE_ROOT, "src/kernel/domain/detectEngine.ts")],
            }),
        ];
        const byFile = new Map([...defaults, ...overrides].map((chunk) => [chunk.fileName, chunk]));
        return pluginsFreeViolations([...byFile.values()]);
    }

    it("covers every published entry but /plugins", () => {
        expect([...PLUGIN_FREE_ENTRY_FILES, "plugins.js"].sort()).toEqual(
            PUBLISHED_ENTRIES.map((subpath) => `${distName(subpath)}.js`).sort(),
        );
    });

    it("accepts entries that share chunks with the plugins entry but none of its code", () => {
        expect(violationsWith()).toEqual([]);
    });

    it.each(["viewer.js", "diff.js", "lint.js", FEATURE_ENTRY_FILES[0]])(
        "rejects %s reaching plugin code",
        (entry) => {
            expect(
                violationsWith(reachChunk(entry, { imports: ["chunks/loader.js"] }), loaderChunk),
            ).toEqual([`${entry} → chunks/loader.js`]);
        },
    );

    it("rejects an entry that reaches plugin code only through a lazy import", () => {
        expect(
            violationsWith(
                reachChunk("design.js", { dynamicImports: ["chunks/loader.js"] }),
                loaderChunk,
            ),
        ).toEqual(["design.js → chunks/loader.js"]);
    });

    it("rejects an entry that imports the plugins entry itself, even without its code", () => {
        expect(
            violationsWith(
                reachChunk("mode.js", { imports: ["plugins.js"] }),
                reachChunk("plugins.js", { dynamicImports: ["chunks/loader.js"] }),
                loaderChunk,
            ),
        ).toEqual(["mode.js → plugins.js", "mode.js → chunks/loader.js"]);
    });

    it("refuses to pass when the plugins entry reaches no module it could look for", () => {
        expect(violationsWith(reachChunk("plugins.js"))).toEqual([
            "plugins.js reaches no src/plugins/ module; update this check's signal",
        ]);
    });

    it("refuses to pass when the build lacks an entry", () => {
        expect(pluginsFreeViolations([])).toHaveLength(PUBLISHED_ENTRIES.length);
    });
});

describe("forbidden package guards", () => {
    const GUARDS = [
        {
            entry: "index.js",
            violationsOf: lintFreeViolations,
            forbidden: ["bpmnlint", "bpmn-js-bpmnlint", "@miragon/bpmnlint-plugin-rules"],
        },
        {
            entry: "design.js",
            violationsOf: designPureViolations,
            forbidden: [
                "camunda-bpmn-moddle/resources/camunda.json",
                "zeebe-bpmn-moddle",
                "camunda-bpmn-js-behaviors/lib/camunda-platform",
                "camunda-transaction-boundaries",
                "bpmn-js-element-templates",
                "@miragon/create-append-c7",
                "minisearch",
                "bpmnlint",
                "bpmn-js-bpmnlint",
                "@miragon/bpmnlint-plugin-rules",
            ],
        },
        {
            entry: "mode.js",
            violationsOf: modePureViolations,
            forbidden: [
                "bpmn-js/lib/Modeler",
                "bpmn-js-token-simulation",
                "diagram-js",
                "diagram-js-minimap",
                "camunda-bpmn-moddle",
                "zeebe-bpmn-moddle",
                "@bpmn-io/properties-panel",
                "bpmnlint",
                "bpmn-js-bpmnlint",
                "@miragon/bpmnlint-plugin-rules",
            ],
        },
    ];
    const cases = GUARDS.flatMap(({ forbidden, ...guard }) =>
        forbidden.map((specifier) => ({ ...guard, specifier })),
    );

    const buildWith = (entry: string, shared: Parameters<typeof reachChunk>[1]): ReachChunk[] => [
        reachChunk(entry, { imports: ["chunks/shared.js"] }),
        reachChunk("chunks/shared.js", shared),
    ];

    it.each(GUARDS)(
        "accepts $entry sharing a chunk with the package's own lint folder",
        ({ entry, violationsOf }) => {
            const chunks = buildWith(entry, {
                imports: ["min-dash"],
                moduleIds: [
                    join(PACKAGE_ROOT, "src/bpmnlint/service/lintAccessor.ts"),
                    join(PACKAGE_ROOT, "../../libs/modeler-types/src/lint/domain/lint.ts"),
                    "\0rolldown/runtime.js",
                ],
            });

            expect(violationsOf(chunks)).toEqual([]);
        },
    );

    it.each(cases)(
        "rejects $entry whose shared chunk imports $specifier",
        ({ entry, violationsOf, specifier }) => {
            expect(violationsOf(buildWith(entry, { imports: [specifier] }))).toEqual([
                `chunks/shared.js → ${specifier}`,
            ]);
        },
    );

    it.each(cases)(
        "rejects $entry whose shared chunk bundles $specifier",
        ({ entry, violationsOf, specifier }) => {
            const moduleIds = [`/repo/node_modules/a/node_modules/${specifier}/index.js?commonjs`];

            expect(violationsOf(buildWith(entry, { moduleIds }))).toEqual([
                `chunks/shared.js → ${specifier}/index.js`,
            ]);
        },
    );

    it("rejects a mode entry that bundles the properties panel library", () => {
        const moduleIds = [join(PACKAGE_ROOT, "../../libs/properties-panel/src/index.ts")];

        expect(modePureViolations(buildWith("mode.js", { moduleIds }))).toEqual([
            "chunks/shared.js → @miragon/bpmn-modeler-properties-panel/index.ts",
        ]);
    });

    it.each(GUARDS)("accepts $entry reaching it only lazily", ({ entry, violationsOf }) => {
        const chunks = [
            reachChunk(entry, { dynamicImports: ["chunks/lazy.js", "bpmnlint"] }),
            reachChunk("chunks/lazy.js", { imports: ["bpmnlint"] }),
        ];

        expect(violationsOf(chunks)).toEqual([]);
    });

    it("accepts the lint overlay's stylesheet, which the editor sheet includes", () => {
        const moduleIds = ["/repo/node_modules/bpmn-js-bpmnlint/dist/assets/css/bpmnlint.css"];

        expect(lintFreeViolations(buildWith("index.js", { moduleIds }))).toEqual([]);
    });

    it("does not take a package whose name only starts like a forbidden one for it", () => {
        expect(lintFreeViolations(buildWith("index.js", { imports: ["bpmnlint-utils"] }))).toEqual(
            [],
        );
    });

    it.each(GUARDS)("refuses to pass when the build lacks $entry", ({ entry, violationsOf }) => {
        expect(violationsOf([])).toEqual([
            `${entry} is not an entry chunk of the build; update this check's signal`,
        ]);
    });
});

describe("feature reach guard", () => {
    const SOURCE_DIR = "/pkg/src";
    const folderOf = (entryFile: string): string => factoryFileOf(entryFile).replace(/\.ts$/, "");
    const factoryOf = (entryFile: string): string =>
        `${SOURCE_DIR}/${folderOf(entryFile)}/adapter/in/${factoryFileOf(entryFile)}`;
    const entryModuleOf = (entryFile: string): string =>
        `${SOURCE_DIR}/${entryFile.replace(/\.js$/, ".ts")}`;

    function chunk(fileName: string, moduleIds: string[], imports: string[] = []): ReachChunk {
        return { fileName, facadeModuleId: null, imports, dynamicImports: [], moduleIds };
    }

    // Each entry's chunk imports its factory's chunk and a chunk all entries share.
    function buildWith(
        overrides: ReachChunk[] = [],
        extraImports: Record<string, string[]> = {},
        factoryOverrides: Record<string, string> = {},
    ) {
        const entries = FEATURE_ENTRY_FILES.flatMap((entryFile): ReachChunk[] => {
            const factoryChunk = `chunks/${folderOf(entryFile)}.js`;
            return [
                {
                    ...chunk(
                        entryFile,
                        [entryModuleOf(entryFile)],
                        [factoryChunk, "chunks/shared.js"],
                    ),
                    facadeModuleId: entryModuleOf(entryFile),
                },
                chunk(factoryChunk, [
                    factoryOf(entryFile),
                    `${SOURCE_DIR}/${folderOf(entryFile)}/domain/rule.ts`,
                ]),
            ];
        });
        const shared = chunk("chunks/shared.js", [
            `${SOURCE_DIR}/kernel/service/kernelSurface.ts`,
            "/repo/libs/modeler-types/src/index.ts",
            "/repo/node_modules/min-dash/dist/index.js",
            "\0@oxc-project+runtime/helpers/defineProperty.js",
        ]);
        const byFile = new Map([...entries, shared].map((output) => [output.fileName, output]));
        for (const output of overrides) byFile.set(output.fileName, output);
        const importsOf = (id: string): string[] => {
            const entryFile = FEATURE_ENTRY_FILES.find((file) => entryModuleOf(file) === id);
            return entryFile
                ? [
                      factoryOverrides[entryFile] ?? factoryOf(entryFile),
                      ...(extraImports[entryFile] ?? []),
                  ]
                : [];
        };
        return featureReachViolations([...byFile.values()], { importsOf, sourceDir: SOURCE_DIR });
    }

    const [entry, otherEntry] = FEATURE_ENTRY_FILES;
    const entryChunk = (imports: string[], dynamicImports: string[] = []): ReachChunk => ({
        ...chunk(entry, [entryModuleOf(entry)], imports),
        facadeModuleId: entryModuleOf(entry),
        dynamicImports,
    });
    const otherFeatureModule = `${SOURCE_DIR}/${folderOf(otherEntry)}/domain/rule.ts`;

    it("accepts entries that reach their factory's folder, the kernel and libraries", () => {
        expect(buildWith()).toEqual([]);
    });

    it("rejects an entry whose chunk graph holds another feature's module", () => {
        const violations = buildWith([
            entryChunk([`chunks/${folderOf(entry)}.js`, "chunks/leak.js"]),
            chunk("chunks/leak.js", [otherFeatureModule]),
        ]);

        expect(violations).toEqual([
            `${entry} → src/${folderOf(otherEntry)}/domain/rule.ts (in chunks/leak.js)`,
        ]);
    });

    it("rejects another feature's module that only a lazy import reaches", () => {
        const violations = buildWith([
            entryChunk([`chunks/${folderOf(entry)}.js`], ["chunks/lazy.js"]),
            chunk("chunks/lazy.js", [otherFeatureModule]),
        ]);

        expect(violations).toEqual([
            `${entry} → src/${folderOf(otherEntry)}/domain/rule.ts (in chunks/lazy.js)`,
        ]);
    });

    it("rejects a shared chunk that holds composition/ next to kernel modules", () => {
        const violations = buildWith([
            chunk("chunks/shared.js", [
                `${SOURCE_DIR}/kernel/service/kernelSurface.ts`,
                `${SOURCE_DIR}/composition/createSurface.ts`,
            ]),
        ]);

        expect(violations).toHaveLength(FEATURE_ENTRY_FILES.length);
        expect(violations[0]).toBe(
            `${FEATURE_ENTRY_FILES[0]} → src/composition/createSurface.ts (in chunks/shared.js)`,
        );
    });

    it("rejects the folder of a second import the entry makes beside its factory", () => {
        const accessor = `${SOURCE_DIR}/${folderOf(otherEntry)}/service/accessor.ts`;
        const violations = buildWith(
            [
                entryChunk([`chunks/${folderOf(entry)}.js`, "chunks/accessor.js"]),
                chunk("chunks/accessor.js", [accessor]),
            ],
            { [entry]: [accessor] },
        );

        expect(violations).toEqual([
            `${entry} → src/${folderOf(otherEntry)}/service/accessor.ts (in chunks/accessor.js)`,
        ]);
    });

    describe("in a folder that holds two entries' factories", () => {
        const [camunda7, camunda8] = ["features/camunda7.js", "features/camunda8.js"];
        const engines = `${SOURCE_DIR}/engines`;
        const camunda7Factory = `${engines}/adapter/in/camunda7Feature.ts`;
        const camunda8Factory = `${engines}/adapter/in/camunda8Feature.ts`;

        function enginesBuild(camunda7Reaches: string[]): string[] {
            const engineEntry = (entryFile: string, factoryChunk: string): ReachChunk => ({
                ...chunk(entryFile, [entryModuleOf(entryFile)], [factoryChunk]),
                facadeModuleId: entryModuleOf(entryFile),
            });
            return buildWith(
                [
                    engineEntry(camunda7, "chunks/camunda7.js"),
                    engineEntry(camunda8, "chunks/camunda8.js"),
                    chunk("chunks/camunda7.js", [camunda7Factory, ...camunda7Reaches]),
                    chunk("chunks/camunda8.js", [camunda8Factory]),
                ],
                {},
                { [camunda7]: camunda7Factory, [camunda8]: camunda8Factory },
            );
        }

        it("accepts a shared module of the folder that is no entry's factory or accessor", () => {
            expect(
                enginesBuild([
                    `${engines}/adapter/in/engineFeature.ts`,
                    `${engines}/domain/popupMenuAnnotationOverrides.ts`,
                ]),
            ).toEqual([]);
        });

        it.each([
            { name: "factory", module: "adapter/in/camunda8Feature.ts" },
            { name: "accessor", module: "service/camunda8Accessor.ts" },
        ])("rejects the sibling entry's $name", ({ module }) => {
            expect(enginesBuild([`${engines}/${module}`])).toEqual([
                `${camunda7} → src/engines/${module} (in chunks/camunda7.js)`,
            ]);
        });
    });

    it("refuses to pass when a feature entry is not an entry chunk of the build", () => {
        expect(buildWith([chunk(entry, [entryModuleOf(entry)])])).toEqual([
            `${entry} is not an entry chunk of the build; update this check's signal`,
        ]);
    });

    it("refuses to pass when an entry imports no factory named after it", () => {
        const violations = featureReachViolations(
            [{ ...chunk(entry, [entryModuleOf(entry)]), facadeModuleId: entryModuleOf(entry) }],
            {
                importsOf: () => [`${SOURCE_DIR}/kernel/service/kernelSurface.ts`],
                sourceDir: SOURCE_DIR,
            },
        );

        expect(violations[0]).toBe(
            `${entry} imports no factory */adapter/in/${factoryFileOf(entry)}`,
        );
    });
});

describe("viewer-surface bundle guard", () => {
    const packageDir = "/repo/packages/bpmn-modeler";
    const featureDirs = ["/repo/libs/bpmn-clipboard/"];
    const options = { packageDir, featureDirs };
    const kernel = [
        "/repo/node_modules/bpmn-js/lib/NavigatedViewer.js",
        `${packageDir}/src/kernel/service/kernelSurface.ts`,
        `${packageDir}/src/kernel/adapter/in/keyboardFocusModule.ts`,
        `${packageDir}/src/composition/createSurface.ts`,
        `${packageDir}/src/composition/kernelDefaults.ts`,
        `${packageDir}/src/composition/surfaceBases.ts`,
        `${packageDir}/src/kernel.ts`,
    ];

    it("passes the kernel, the viewer and the code viewer modules share with the modeler", () => {
        const ids = [
            ...kernel,
            "/repo/node_modules/bpmn-js/lib/features/modeling/util/ModelingUtil.js",
            "/repo/libs/modeler-browser/src/index.ts",
        ];

        expect(modulesOutsideViewerSurface(ids, options)).toEqual([]);
        expect(missingViewerSurfaceControls(ids, { packageDir })).toEqual([]);
    });

    it.each([
        "/repo/node_modules/bpmn-js/lib/Modeler.js",
        "/repo/node_modules/bpmn-js/lib/BaseModeler.js",
        "/repo/node_modules/bpmn-js/dist/bpmn-modeler.development.js",
        "/repo/node_modules/bpmn-js/dist/bpmn-modeler.production.min.js",
        "/repo/libs/bpmn-clipboard/src/index.ts",
        `${packageDir}/src/composition/createModeler.ts`,
        `${packageDir}/src/clipboard/adapter/in/clipboardFeature.ts`,
        `${packageDir}/src/composition/presets/bpmnModeler.ts`,
        `${packageDir}/src/unpublished.ts`,
    ])("rejects %s", (id) => {
        expect(modulesOutsideViewerSurface([...kernel, id], options)).toEqual([id]);
    });

    it("refuses to pass a bundle that misses the viewer or the kernel", () => {
        expect(missingViewerSurfaceControls(kernel.slice(1), { packageDir })).toEqual([
            "/bpmn-js/lib/NavigatedViewer.js",
        ]);
        expect(missingViewerSurfaceControls([kernel[0]], { packageDir })).toHaveLength(2);
    });

    it("finds a feature library by its bpmn-js or diagram-js dependency, whatever its kind", () => {
        const repoRoot = temporaryDirectory();
        const manifests: Record<string, Record<string, unknown>> = {
            "hexagonal-peer": {
                architecture: "hexagonal",
                peerDependencies: { "bpmn-js": "1" },
            },
            "flat-dependency": { architecture: "flat", dependencies: { "diagram-js": "1" } },
            "kind-only": { architecture: "flat" },
            "dev-only": { architecture: "hexagonal", devDependencies: { "bpmn-js": "1" } },
        };
        for (const [name, manifest] of Object.entries(manifests)) {
            mkdirSync(join(repoRoot, "libs", name), { recursive: true });
            writeJson(join(repoRoot, "libs", name, "package.json"), manifest);
        }
        mkdirSync(join(repoRoot, "libs", "no-manifest"));

        expect(
            featureLibraryDirs(repoRoot)
                .map((dir) => basename(dir))
                .sort(),
        ).toEqual(["flat-dependency", "hexagonal-peer"]);
    });

    it("finds the repo's feature libraries and skips the libraries without bpmn-js", () => {
        const dirs = featureLibraryDirs();

        expect(dirs.some((dir) => dir.endsWith("/libs/bpmn-clipboard/"))).toBe(true);
        expect(dirs.some((dir) => dir.endsWith("/libs/flow-navigation/"))).toBe(true);
        expect(dirs.some((dir) => dir.endsWith("/libs/modeler-browser/"))).toBe(false);
        expect(dirs.some((dir) => dir.endsWith("/libs/modeler-types/"))).toBe(false);
    });
});

const factorySubpathNames = Object.keys(import.meta.glob("./*/adapter/in/*Feature.ts"))
    .map((path) => basename(path, ".ts"))
    .filter((fileName) => !(fileName in COVERED_THROUGH))
    .map((fileName) =>
        fileName.replace(/Feature$/, "").replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`),
    );

const FEATURE_SUBPATH = "./features/";

const featureEntries = PUBLISHED_ENTRIES.filter((subpath) =>
    subpath.startsWith(FEATURE_SUBPATH),
).map((subpath) => subpath.slice(FEATURE_SUBPATH.length));

// Factory files #2217 publishes later, each with the reason it waits.
const HELD_BACK_FEATURES: Record<string, string> = {
    "lint": "its options repeat the surface's mode; their shape is still open",
    "inline-scripting": "its accessor's declarations leak a private-library import (#2878)",
    "template-icons": "only the built-in surfaces compose it so far",
    "template-unlinking": "only Orca composes it, through /unpublished",
};

describe("published entry list", () => {
    const packageFile = (path: string) => join(__dirname, "..", path);
    const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

    it("is the export map's JS subpaths, each pointing at its dist files", () => {
        const { exports } = readJson(packageFile("package.json")) as {
            exports: Record<string, string | Record<string, string>>;
        };
        const jsExports = Object.fromEntries(
            Object.entries(exports).filter(
                ([subpath]) => subpath !== "./package.json" && !subpath.endsWith(".css"),
            ),
        );

        expect(jsExports).toEqual(
            Object.fromEntries(
                PUBLISHED_ENTRIES.map((subpath) => [
                    subpath,
                    {
                        types: `./dist/${distName(subpath)}.d.ts`,
                        import: `./dist/${distName(subpath)}.js`,
                    },
                ]),
            ),
        );
    });

    it("is the export map's stylesheet subpaths, each pointing at its dist file", () => {
        const { exports } = readJson(packageFile("package.json")) as {
            exports: Record<string, string | Record<string, string>>;
        };
        const stylesheetExports = Object.fromEntries(
            Object.entries(exports).filter(([subpath]) => subpath.endsWith(".css")),
        );

        expect(stylesheetExports).toEqual(
            Object.fromEntries(
                Object.entries(PUBLISHED_STYLESHEETS).map(([subpath, file]) => [
                    subpath,
                    `./dist/${file}`,
                ]),
            ),
        );
    });

    it("resolves every entry through a tsconfig path to its source file", () => {
        const { paths } = readJson(packageFile("../../tsconfig.base.json")).compilerOptions as {
            paths: Record<string, string[]>;
        };
        const specifier = (subpath: string) =>
            subpath === "." ? "@miragon/bpmn-modeler" : `@miragon/bpmn-modeler/${subpath.slice(2)}`;

        // One wildcard serves every feature entry, as `x/*` keys do for the libraries' subpaths.
        const [featureTarget = ""] =
            paths[`@miragon/bpmn-modeler/${FEATURE_SUBPATH.slice(2)}*`] ?? [];
        // A path pattern holds exactly one `*`.
        const [targetPrefix, targetSuffix] = featureTarget.split("*");
        const resolvedPath = (subpath: string) =>
            subpath.startsWith(FEATURE_SUBPATH)
                ? `${targetPrefix}${subpath.slice(FEATURE_SUBPATH.length)}.ts${targetSuffix}`
                : paths[specifier(subpath)]?.[0];

        expect(PUBLISHED_ENTRIES.map((subpath) => [subpath, resolvedPath(subpath)])).toEqual(
            PUBLISHED_ENTRIES.map((subpath) => [
                subpath,
                `./packages/bpmn-modeler/${sourcePath(subpath)}`,
            ]),
        );
        expect(
            PUBLISHED_ENTRIES.map(sourcePath).filter((path) => !existsSync(packageFile(path))),
        ).toEqual([]);
    });

    it("publishes the kernel and its sheet", () => {
        expect(PUBLISHED_ENTRIES).toContain("./kernel");
        expect(PUBLISHED_STYLESHEETS["./kernel.css"]).toBe("kernel.css");
    });

    it("names each feature entry after a factory file", () => {
        expect(factorySubpathNames).toContain("readonly-token-simulation");
        expect(factorySubpathNames).not.toContain("engine");
        expect(featureEntries).toContain("readonly-token-simulation");
        expect(featureEntries.filter((name) => !factorySubpathNames.includes(name))).toEqual([]);
    });

    it("publishes every factory file but the held-back ones", () => {
        expect(factorySubpathNames.filter((name) => !featureEntries.includes(name)).sort()).toEqual(
            Object.keys(HELD_BACK_FEATURES).sort(),
        );
    });

    it("publishes each feature entry's sheet beside it, and no sheet without its entry", () => {
        const featureSheets = Object.entries(PUBLISHED_STYLESHEETS).filter(([subpath]) =>
            subpath.startsWith(FEATURE_SUBPATH),
        );
        const entriesWithSheets = featureEntries.filter((name) =>
            existsSync(join(__dirname, "styles/features", `${name}.css`)),
        );

        expect(entriesWithSheets).toContain("properties-panel");
        expect(Object.fromEntries(featureSheets)).toEqual(
            Object.fromEntries(
                entriesWithSheets.map((name) => [
                    `${FEATURE_SUBPATH}${name}.css`,
                    `features/${name}.css`,
                ]),
            ),
        );
    });
});

describe("sheet builds", () => {
    // vite.config.mts is the library build; it reads its inventory through a file URL jsdom lacks.
    const buildConfigs = import.meta.glob<UserConfig>("../vite.*.config.mts", {
        eager: true,
        import: "default",
    });

    // Library mode inlines a sheet's assets. Any other build writes its url()s against `base`,
    // which defaults to the site root, and a client's bundler cannot resolve `/bpmn.eot`.
    it("write their url()s relative to the sheet outside library mode", () => {
        const sheetBuilds = Object.entries(buildConfigs).filter(([, config]) => !config.build?.lib);

        expect(sheetBuilds.map(([path]) => path)).toContain("../vite.viewer-css.config.mts");
        expect(
            sheetBuilds.filter(([, config]) => config.base !== "./").map(([path]) => path),
        ).toEqual([]);
    });
});

describe("kernel sheet", () => {
    const kernelSheet = join(__dirname, "styles/kernel.css");
    const kernelLeaves = sheetsWithRules(kernelSheet);

    it("is built on its own", () => {
        expect(kernelCssConfig.build?.rollupOptions?.input).toEqual({ kernel: kernelSheet });
    });

    // A kernel client loads it instead of a surface sheet, so it may only cut leaves the viewer
    // sheet ships, in the viewer sheet's order.
    it("holds only sheets the viewer sheet carries, in its order", () => {
        const viewerLeaves = sheetsWithRules(join(__dirname, "styles/viewer.css"));

        expect(kernelLeaves.filter((leaf) => !viewerLeaves.includes(leaf))).toEqual([]);
        expect(kernelLeaves).toEqual(viewerLeaves.filter((leaf) => kernelLeaves.includes(leaf)));
    });

    // The library mappings also name the panel's and DMN's classes; a selector that matches nothing costs nothing.
    it("carries the diagram, the font, the roles, the library mappings, the islands and the dark palette, and no feature's rules", () => {
        expect(kernelLeaves).toEqual([
            expect.stringMatching(/\/diagram-js\/assets\/diagram-js\.css$/),
            expect.stringMatching(/\/bpmn-js\/dist\/assets\/bpmn-js\.css$/),
            expect.stringMatching(/\/bpmn-js\/dist\/assets\/bpmn-font\/css\/bpmn-embedded\.css$/),
            expect.stringMatching(/\/libs\/modeler-browser\/src\/theme\/modelerRoles\.light\.css$/),
            expect.stringMatching(/\/libs\/modeler-browser\/src\/theme\/libraryFonts\.css$/),
            expect.stringMatching(/\/libs\/modeler-browser\/src\/theme\/libraryCanvas\.css$/),
            expect.stringMatching(/\/libs\/modeler-browser\/src\/theme\/libraryTheme\.css$/),
            expect.stringMatching(/\/libs\/modeler-browser\/src\/theme\/island\.css$/),
            expect.stringMatching(/\/libs\/modeler-browser\/src\/theme\/libraryChrome\.css$/),
            expect.stringMatching(/\/libs\/modeler-browser\/src\/theme\/modelerRoles\.dark\.css$/),
            expect.stringMatching(/\/libs\/modeler-browser\/src\/theme\/libraryTheme\.dark\.css$/),
            expect.stringMatching(/\/styles\/dark-theme\/colors\.css$/),
            expect.stringMatching(/\/styles\/dark-theme\/diagram-js\.css$/),
        ]);
    });

    // The canvas sets itself apart from the IDE: the host picks the mode and contrast, never a colour.
    it("reads no colour of the IDE's", () => {
        const offenders = kernelLeaves.filter((leaf) =>
            /--vscode-/.test(readFileSync(leaf, "utf8")),
        );

        expect(offenders).toEqual([]);
    });
});

// The legacy builds strip the theme scope, so a role block for dark reaching the light sheet would
// land on :root and win there.
describe("legacy theme sheets", () => {
    const lightRoles = expect.stringMatching(/\/theme\/modelerRoles\.light\.css$/);
    const darkRoles = expect.stringMatching(/\/theme\/modelerRoles\.dark\.css$/);

    it("give the light sheet the light roles only, and the canvas mapping", () => {
        const leaves = sheetsWithRules(join(__dirname, "styles/light-theme/index.css"));

        expect(leaves).toContainEqual(lightRoles);
        expect(leaves).not.toContainEqual(darkRoles);
        expect(leaves).toContainEqual(expect.stringMatching(/\/theme\/libraryCanvas\.css$/));
        expect(leaves).toContainEqual(expect.stringMatching(/\/theme\/libraryTheme\.css$/));
        expect(leaves).toContainEqual(expect.stringMatching(/\/theme\/island\.css$/));
        expect(leaves).toContainEqual(expect.stringMatching(/\/theme\/libraryChrome\.css$/));
        expect(leaves).not.toContainEqual(
            expect.stringMatching(/\/theme\/libraryTheme\.dark\.css$/),
        );
    });

    it("give the dark sheet the dark roles after the light ones", () => {
        const leaves = sheetsWithRules(join(__dirname, "styles/dark-theme/index.css"));
        const roleSheets = leaves.filter((leaf) => /\/theme\/modelerRoles\./.test(leaf));

        expect(roleSheets).toEqual([lightRoles, darkRoles]);
    });
});

describe("feature sheets", () => {
    const featureSheetsDir = join(__dirname, "styles/features");
    const featureSheets = readdirSync(featureSheetsDir).filter((fileName) =>
        fileName.endsWith(".css"),
    );
    const packageRelative = (path: string) => relative(join(__dirname, ".."), path);

    it("names each feature sheet after a factory file", () => {
        expect(featureSheets).toContain("readonly-token-simulation.css");
        expect(
            featureSheets.filter(
                (fileName) => !factorySubpathNames.includes(basename(fileName, ".css")),
            ),
        ).toEqual([]);
    });

    // A feature sheet may only cut rules from sheets a surface ships today, so building it
    // adds no CSS that no surface carries.
    it("holds only sheets that a surface sheet already carries", () => {
        const shippedSheets = new Set(
            [...surfaceEntrySheets(), ...editorSheets()].flatMap((sheet) => sheetsWithRules(sheet)),
        );

        const offenders = featureSheets.flatMap((fileName) => {
            const leaves = sheetsWithRules(join(featureSheetsDir, fileName));
            if (leaves.length === 0) return [`${fileName} holds no rules`];
            return leaves
                .filter((leaf) => !shippedSheets.has(leaf))
                .map((leaf) => `${fileName} → ${packageRelative(leaf)}`);
        });

        expect(offenders).toEqual([]);
    });

    // The dark panel rules read the token mapping and its dark switches, which only the roles resolve.
    it("carries the roles and the token mapping wherever it carries the dark properties panel", () => {
        const needed = [
            "modelerRoles.light.css",
            "modelerRoles.dark.css",
            "libraryTheme.css",
            "libraryTheme.dark.css",
        ];
        const offenders = featureSheets.filter((fileName) => {
            const leaves = sheetsWithRules(join(featureSheetsDir, fileName)).map((leaf) =>
                basename(leaf),
            );
            const darkPanel = leaves.some((leaf) =>
                ["propertiesPanel.dark.css", "libraryTheme.dark.css"].includes(leaf),
            );
            return darkPanel && !needed.every((sheet) => leaves.includes(sheet));
        });

        expect(offenders).toEqual([]);
    });

    // The panel sets itself apart from the IDE too, and the `--dt-*` palette is the canvas chrome's.
    it.each(["properties-panel.css", "neutral-panel.css", "element-ids.css"])(
        "reads no colour of the IDE's or the dark palette's in %s",
        (fileName) => {
            const offenders = sheetsWithRules(join(featureSheetsDir, fileName))
                .filter((leaf) => !leaf.includes("node_modules"))
                .filter((leaf) => !leaf.endsWith("dark-theme/colors.css"))
                .filter((leaf) => /--vscode-|var\(--dt-/.test(readFileSync(leaf, "utf8")))
                .map(packageRelative);

            expect(offenders).toEqual([]);
        },
    );

    // The page and the panel divider belong to the host; a client that loads one feature
    // sheet must not get its page recoloured. A `:root` rule that only declares custom
    // properties paints nothing.
    it("styles no page element and no host panel chrome", () => {
        const scanned = featureSheets.flatMap((fileName) =>
            sheetsWithRules(join(featureSheetsDir, fileName)).map((leaf) => ({ fileName, leaf })),
        );
        const offenders = scanned.flatMap(({ fileName, leaf }) =>
            pageRules(readFileSync(leaf, "utf8")).map(
                (selector) => `${fileName} → ${packageRelative(leaf)}: ${selector}`,
            ),
        );

        expect(scanned).not.toEqual([]);
        expect(offenders).toEqual([]);
    });

    it.each([
        ["body", "body { color: red }"],
        ["html", "html { margin: 0 }"],
        ["the root", ':root[data-bpmn-theme="dark"] { background-color: black }'],
        ["the root as an ancestor of body", ':root[data-bpmn-theme="dark"] body { color: red }'],
        ["the panel divider", ':root[data-bpmn-theme="dark"] .panel-resizer { color: red }'],
        ["the divider's toggle", ".panel-resizer-toggle:hover { color: red }"],
        ["the panel's host element", ".properties-panel-parent[data-bpmn-theme] { border: 0 }"],
        ["body inside :where()", ":where(body) { margin: 0 }"],
        ["the panel divider inside :is()", ":is(.panel-resizer) { color: red }"],
        ["html inside :not()", ".am-x:not(html) { color: red }"],
        ["the panel divider inside :has()", ".am-x:has(.panel-resizer) { color: red }"],
        ["the root inside :is()", ':is(:root[data-bpmn-theme="dark"]) { background: black }'],
        [
            "the root through a nested &",
            ':root[data-bpmn-theme="dark"] { & { background: black } }',
        ],
        ["body through a nested selector", ':root[data-bpmn-theme="dark"] { body { color: red } }'],
    ])("reads a rule for %s as page styling", (_target, css) => {
        expect(pageRules(css)).toHaveLength(1);
    });

    it.each([
        ["custom properties on the root", ":root { --am-bg: #fff }"],
        ["a class that ends in -body", ".am-body { flex: 1 }"],
        [
            "a panel element under the root scope",
            ':root[data-bpmn-theme="dark"] .bio-x { color: red }',
        ],
        ["a panel element nested under the root scope", ":root { & .bio-x { color: red } }"],
        ["a panel element under :not(:root)", ".bio-x:not(:root) { color: red }"],
        ["a panel element under :has(:root)", ".bio-x:has(:root) { color: red }"],
    ])("does not read %s as page styling", (_target, css) => {
        expect(pageRules(css)).toEqual([]);
    });
});

const HOST_CHROME_CLASSES = new Set([
    "panel-resizer",
    "panel-resizer-toggle",
    "properties-panel-parent",
    "panel-header",
    "panel-header-slot",
    "panel-header-title",
    "panel-header-close",
    "panel-edge-toggle",
    "panel-mount",
]);

/** The selectors in `css` that style the page itself or the host's panel chrome. */
function pageRules(css: string): string[] {
    const selectors: string[] = [];
    postcss.parse(css).walkRules((rule) => {
        const paintsElement = rule.nodes.some(
            (node) => node.type === "decl" && !node.prop.startsWith("--"),
        );
        selectorParser((root) => {
            root.each((selector) => {
                if (namesPageOrChrome(selector) || (paintsElement && targetsRoot(selector))) {
                    selectors.push(selector.toString().trim());
                }
            });
        }).processSync(resolvedSelector(rule));
    });
    return selectors;
}

/** `rule`'s selector with CSS nesting resolved: `&` reads as `:is(<parent>)`. */
function resolvedSelector(rule: postcss.Rule): string {
    let ancestor: postcss.Node | undefined = rule.parent;
    while (ancestor && ancestor.type !== "rule") ancestor = ancestor.parent;
    if (!ancestor) return rule.selector;
    const parent = `:is(${resolvedSelector(ancestor as postcss.Rule)})`;
    return rule.selectors
        .map((selector) =>
            selector.includes("&") ? selector.replaceAll("&", parent) : `${parent} ${selector}`,
        )
        .join(", ");
}

function namesPageOrChrome(selector: selectorParser.Selector): boolean {
    let names = false;
    selector.walk((node) => {
        if (
            (node.type === "tag" && ["body", "html"].includes(node.value)) ||
            (node.type === "class" && HOST_CHROME_CLASSES.has(node.value))
        ) {
            names = true;
        }
    });
    return names;
}

// Only :is() and :where() put their argument in the subject's place; :not() and :has() do not.
function targetsRoot(selector: selectorParser.Selector): boolean {
    const nodes = selector.nodes;
    const subjectStart = nodes.findLastIndex((node) => node.type === "combinator") + 1;
    return nodes
        .slice(subjectStart)
        .some(
            (node) =>
                node.type === "pseudo" &&
                (node.value === ":root" ||
                    ([":is", ":where"].includes(node.value) && node.nodes.some(targetsRoot))),
        );
}

/** The sheet entries of the CSS builds whose output a surface ships. */
function surfaceEntrySheets(): string[] {
    return [themesConfig, viewerCssConfig].flatMap((config) =>
        Object.values(config.build?.rollupOptions?.input as Record<string, string>),
    );
}

/** The sheets the lib build merges into `styles.css`, in the plugin's list. */
function editorSheets(): string[] {
    const rootEntry = join(__dirname, "index.ts");
    return EDITOR_SHEET_ORDER.map((sheet) => resolveCssImport(sheet, rootEntry));
}

function resolveCssImport(specifier: string, importer: string): string {
    if (specifier.startsWith(".")) return join(dirname(importer), specifier);
    const alias = workspaceAliases.find(({ find }) => (find as RegExp).test(specifier));
    return alias
        ? specifier.replace(alias.find, alias.replacement)
        : requireFromPackage.resolve(specifier);
}

// The mode switch sets itself apart from the IDE like the canvas: the host picks the mode, never a colour.
describe("the mode sheet", () => {
    it("reads no colour of the IDE's", () => {
        expect(readFileSync(join(__dirname, "styles/mode.css"), "utf8")).not.toMatch(/--vscode-/);
    });
});

// diagram-js's chrome and our own overlays read the roles in every mode, so no dark palette is left.
describe("the canvas chrome", () => {
    const source = (path: string) =>
        readFileSync(join(__dirname, path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

    it("leaves the palette, pad, popups and search to libraryChrome.css", () => {
        expect(source("styles/dark-theme/diagram-js.css")).not.toMatch(
            /--(palette|popup|context-pad|search)-[\w-]+\s*:/,
        );
    });

    it.each([
        "../../../libs/append-menu/src/append-menu.css",
        "../../../libs/element-template-chooser/src/chooser.css",
        "styles/dark-theme/diagram-js.css",
    ])("paints %s without the dark palette or the IDE's colours", (path) => {
        expect(source(path)).not.toMatch(/--dt-|--vscode-/);
    });

    it.each(["bpmnlint/adapter/in/bpmnlint.css", "styles/dark-theme/token-sim.css"])(
        "paints %s with the roles, no fixed colour",
        (path) => {
            expect(source(path)).not.toMatch(/#[0-9a-f]{3,8}\b|\brgba?\(|--dt-|--vscode-/i);
        },
    );

    it("lets token simulation's controls follow the variables in dark, not forced colours", () => {
        expect(source("styles/dark-theme/token-sim.css")).not.toMatch(
            /\.bts-(toggle-mode|entry|context-pad|set-animation-speed|log)[^{]*\{[^}]*!important/,
        );
    });

    it.each([
        "styles/light-theme/index.css",
        "styles/dark-theme/index.css",
        "styles/themesWithoutElementTemplates.css",
        "styles/viewer.css",
        "styles/design.css",
        "styles/features/token-simulation.css",
        "styles/features/readonly-token-simulation.css",
    ])("gives %s token simulation's chrome wherever it loads token simulation", (sheet) => {
        expect(sheetsWithRules(join(__dirname, sheet))).toContainEqual(
            expect.stringMatching(/\/tokenSimulation\/adapter\/in\/tokenSimulationChrome\.css$/),
        );
    });
});
