import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { guardedValueComparisons } from "./guardedValues";
import { readTypeProgram } from "../adapter/out/typeProgram";

const IMPORTS = `import type { Engine } from "../engine";
import type { SurfaceMode } from "../surfaceMode";
`;

/** `reported` holds the line of each comparison in `text`, 1-based. */
const COMPARISONS = [
    {
        comparison: "an engine read into a local",
        text: `declare const target: { readonly engine: Engine };
const engine = target.engine;
export const other = engine !== "c7";`,
        reported: ["3: Engine"],
    },
    {
        comparison: "an optional engine",
        text: `declare const target: { readonly engine: Engine } | undefined;
export const other = target?.engine !== "c7";`,
        reported: ["2: Engine"],
    },
    {
        comparison: "an engine known to be set",
        text: `declare const target: { readonly engine?: Engine };
export const isC7 = target.engine! === "c7";`,
        reported: ["2: Engine"],
    },
    {
        comparison: "an unregistered union",
        text: `declare const auth: { readonly type: "none" | "basic" };
export const isBasic = auth.type === "basic";`,
        reported: [],
    },
    {
        comparison: "a raw string",
        text: `declare const raw: string;
export const isC7 = raw === "c7";`,
        reported: [],
    },
    {
        comparison: "an engine with another engine",
        text: `declare const engines: readonly [Engine, Engine];
export const same = engines[0] === engines[1];`,
        reported: [],
    },
    {
        comparison: "an engine by order",
        text: `declare const engine: Engine;
export const before = engine < "c8";`,
        reported: [],
    },
    {
        comparison: "each case of a switch over an engine",
        text: `declare const config: { readonly engine: Engine };
switch (config.engine) {
    case "c7":
        break;
    case \`c8\`:
        break;
    default:
}`,
        reported: ["3: Engine", "5: Engine"],
    },
    {
        comparison: "each case of a switch over a raw string",
        text: `declare const raw: string;
switch (raw) {
    case "c7":
        break;
}`,
        reported: [],
    },
    {
        comparison: "a literal on the left",
        text: `declare const engine: Engine;
export const isC8 = "c8" == engine;`,
        reported: ["2: Engine"],
    },
    {
        comparison: "an engine and a literal in parentheses",
        text: `declare const engine: Engine;
export const isC8 = (engine) === ("c8");`,
        reported: ["2: Engine"],
    },
    {
        comparison: "a type parameter constrained to an engine",
        text: `export const isC8 = <E extends Engine>(engine: E): boolean => engine === "c8";`,
        reported: ["1: Engine"],
    },
    {
        comparison: "a type parameter without a constraint",
        text: `export const isC8 = <E>(engine: E): boolean => (engine as unknown) === "c8" || engine === "c8";`,
        reported: [],
    },
    {
        comparison: "what a call returns",
        text: `declare function engineOf(): Engine;
export const isC7 = engineOf() === "c7";`,
        reported: ["2: Engine"],
    },
    {
        comparison: "a union of some surface modes",
        text: `declare const mode: "design" | "implement";
export const other = mode !== "design";`,
        reported: ["2: SurfaceMode"],
    },
    {
        comparison: "a surface mode narrowed before each comparison",
        text: `declare const mode: SurfaceMode;
export const isDesign = mode !== "view" &&
    mode === "design";`,
        reported: ["2: SurfaceMode", "3: SurfaceMode"],
    },
    {
        comparison: "a surface mode read through this",
        text: `export class Panel {
    constructor(private readonly mode: "design" | "implement") {}
    isDesign(): boolean { return this.mode === "design"; }
}`,
        reported: ["3: SurfaceMode"],
    },
    {
        comparison: "an unknown parsed by a guard",
        text: `declare const raw: unknown;
declare function isEngine(value: unknown): value is Engine;
export const isC7 = isEngine(raw) && raw === "c7";`,
        reported: ["3: Engine"],
    },
    {
        comparison: "an unregistered union narrowed into the surface modes",
        text: `declare const tab: "view" | "diff";
if (tab === "diff") { void tab; } else if (tab === "view") { void tab; }`,
        reported: [],
    },
    {
        comparison: "an unregistered discriminant narrowed into the surface modes",
        text: `declare const change: { readonly kind: "view" } | { readonly kind: "diff" };
if (change.kind === "diff") { void change; } else if (change.kind === "view") { void change; }`,
        reported: [],
    },
    {
        comparison: "an unregistered discriminant read by bracket access",
        text: `declare const change: { readonly kind: "view" } | { readonly kind: "diff" };
if (change["kind"] === "diff") { void change; } else if (change["kind"] === "view") { void change; }`,
        reported: [],
    },
    {
        comparison: "a wider union narrowed into the engines",
        text: `declare const scope: Engine | "both";
export const isC7 = scope !== "both" && scope === "c7";`,
        reported: ["2: Engine"],
    },
    {
        comparison: "a wider union narrowed into the surface modes by a guard",
        text: `declare const raw: SurfaceMode | "diff";
declare function isSurfaceMode(value: unknown): value is SurfaceMode;
export const isView = isSurfaceMode(raw) && raw === "view";`,
        reported: ["3: SurfaceMode"],
    },
];

describe("guarded value comparisons", () => {
    let root: string;
    let program: ts.Program;

    const engine = () => ({ name: "Engine", module: join(root, "src/engine.ts") });
    const surfaceMode = () => ({ name: "SurfaceMode", module: join(root, "src/surfaceMode.ts") });
    const caseFile = (index: number): string => join(root, `src/cases/case${index}.ts`);

    beforeAll(() => {
        root = mkdtempSync(join(tmpdir(), "guarded-values-"));
        mkdirSync(join(root, "src/cases"), { recursive: true });
        writeFileSync(
            join(root, "tsconfig.json"),
            JSON.stringify({
                compilerOptions: { strict: true, lib: ["ES2021"], types: [], module: "esnext" },
                include: ["src/**/*.ts"],
            }),
        );
        writeFileSync(
            join(root, "src/engine.ts"),
            `export type Engine = "c7" | "c8";
export interface EngineCapabilities { readonly verifies: boolean }
export const isC7 = (engine: Engine): boolean => engine === "c7";`,
        );
        writeFileSync(
            join(root, "src/surfaceMode.ts"),
            `export type SurfaceMode = "view" | "design" | "implement";`,
        );
        writeFileSync(join(root, "src/index.ts"), `export type { Engine } from "./engine";`);
        writeFileSync(join(root, "src/script.ts"), `declare const loose: "c7";`);
        COMPARISONS.forEach(({ text }, index) => {
            writeFileSync(caseFile(index), `${IMPORTS}${text}`);
        });
        program = readTypeProgram(join(root, "tsconfig.json"));
    });

    afterAll(() => {
        rmSync(root, { recursive: true, force: true });
    });

    it.each(COMPARISONS.map((row, index) => ({ ...row, index })))(
        "reports $reported for $comparison",
        ({ index, reported }) => {
            const importLines = IMPORTS.split("\n").length - 1;
            expect(
                guardedValueComparisons(program, [engine(), surfaceMode()], [caseFile(index)]),
            ).toEqual(
                reported.map((row) => {
                    const [line, typeName] = row.split(": ");
                    return { file: caseFile(index), line: Number(line) + importLines, typeName };
                }),
            );
        },
    );

    it("leaves the home of a type alone", () => {
        const { module } = engine();

        expect(guardedValueComparisons(program, [engine()], [module])).toEqual([]);
    });

    it("follows a type its home re-exports", () => {
        const { module } = engine();
        const reExported = { name: "Engine", module: join(root, "src/index.ts") };

        expect(guardedValueComparisons(program, [reExported], [module])).toEqual([
            { file: module, line: 3, typeName: "Engine" },
        ]);
    });

    it.each([
        { entry: "a module outside the program", name: "Engine", module: "src/missing.ts" },
        { entry: "a file that is no module", name: "Engine", module: "src/script.ts" },
        { entry: "an export the module lacks", name: "Engines", module: "src/engine.ts" },
        {
            entry: "a type that is no union of string literals",
            name: "EngineCapabilities",
            module: "src/engine.ts",
        },
    ])("rejects a registry entry naming $entry", ({ name, module }) => {
        const entry = { name, module: join(root, module) };

        expect(() => guardedValueComparisons(program, [entry], [caseFile(0)])).toThrow(
            `Guarded type ${name}: `,
        );
    });

    it("rejects a file outside the program", () => {
        expect(() => guardedValueComparisons(program, [engine()], ["/missing.ts"])).toThrow(
            "/missing.ts is not in the program",
        );
    });
});
