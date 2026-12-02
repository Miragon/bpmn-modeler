import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { UserConfig } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { checkDts } from "../scripts/check-dts.mjs";

const temporaryDirectories: string[] = [];

function distWithIndexDts(indexDts: string): string {
    const root = mkdtempSync(join(tmpdir(), "dmn-modeler-guard-"));
    temporaryDirectories.push(root);
    const distDir = join(root, "dist");
    mkdirSync(distDir);
    writeFileSync(join(distDir, "index.d.ts"), indexDts);
    return distDir;
}

afterEach(() => {
    for (const directory of temporaryDirectories.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

describe("declaration roll-up guard", () => {
    it("accepts a clean entry", () => {
        const distDir = distWithIndexDts("export declare function createModeler(): void;\n");

        expect(checkDts({ distDir })).toEqual({ checkedEntries: 1 });
    });

    it("rejects a declared internal diff viewer function", () => {
        const distDir = distWithIndexDts(
            "export declare function createDiffViewer(container: HTMLElement): unknown;\n",
        );

        expect(() => checkDts({ distDir })).toThrow(/declares internal: createDiffViewer/);
    });

    it.each([
        ["DmnDiffMarks", "export declare interface DmnDiffMarks {}\n"],
        ["DmnDiffViewerHandle", "declare interface DmnDiffViewerHandle {}\n"],
        ["DmnDiffViewerOptions", "export declare interface DmnDiffViewerOptions {}\n"],
        ["DmnDiffStatus", 'export declare type DmnDiffStatus = "added";\n'],
        ["DmnTableMarks", "export declare interface DmnTableMarks {}\n"],
    ])("rejects the declared internal diff type %s", (name, declaration) => {
        const distDir = distWithIndexDts(declaration);

        expect(() => checkDts({ distDir })).toThrow(`declares internal: ${name} `);
    });

    it("accepts the comment API Extractor leaves for a trimmed declaration", () => {
        const distDir = distWithIndexDts(
            "/* Excluded from this release type: createDiffViewer */\n" +
                "/* Excluded from this release type: DmnTableMarks */\n" +
                "export declare function createModeler(): void;\n",
        );

        expect(() => checkDts({ distDir })).not.toThrow();
    });

    it("rejects a leaked protocol symbol", () => {
        const distDir = distWithIndexDts("export declare const api: HostApi;\n");

        expect(() => checkDts({ distDir })).toThrow(/leaked private symbols: HostApi/);
    });

    it("rejects a leaked dmn-js import", () => {
        const distDir = distWithIndexDts('import type { Y } from "dmn-js/lib/Modeler";\n');

        expect(() => checkDts({ distDir })).toThrow(/leaked private symbols: from "dmn-js/);
    });

    it("rejects a leaked private-lib import", () => {
        const distDir = distWithIndexDts('import type { X } from "@miragon/bpmn-modeler-types";\n');

        expect(() => checkDts({ distDir })).toThrow(
            /leaked private-lib import: @miragon\/bpmn-modeler-types/,
        );
    });

    it("rejects an import of each library the build config inlines", () => {
        const distDir = distWithIndexDts(
            'import type { X } from "@miragon/bpmn-modeler-layout";\n',
        );
        const configPath = join(distDir, "..", "inlined-libraries.json");
        writeFileSync(
            configPath,
            JSON.stringify([
                { name: "@miragon/bpmn-modeler-layout", sourceRoot: "../../libs/bpmn-layout/src" },
            ]),
        );

        expect(() => checkDts({ distDir, configPath })).toThrow(
            /leaked private-lib import: @miragon\/bpmn-modeler-layout/,
        );
    });

    it("rejects an ambient function declaration with a body", () => {
        const distDir = distWithIndexDts("export declare function f() { return 1; }\n");

        expect(() => checkDts({ distDir })).toThrow(/invalid ambient declaration/);
    });

    it("rejects a missing build output", () => {
        const root = mkdtempSync(join(tmpdir(), "dmn-modeler-guard-"));
        temporaryDirectories.push(root);

        expect(() => checkDts({ distDir: join(root, "dist") })).toThrow(
            /not found — run the lib build first/,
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
    // which defaults to the site root, and a client's bundler cannot resolve `/dmn.eot`.
    it("write their url()s relative to the sheet outside library mode", () => {
        const sheetBuilds = Object.entries(buildConfigs).filter(([, config]) => !config.build?.lib);

        expect(sheetBuilds.map(([path]) => path)).toContain("../vite.themes.config.mts");
        expect(
            sheetBuilds.filter(([, config]) => config.base !== "./").map(([path]) => path),
        ).toEqual([]);
    });
});
