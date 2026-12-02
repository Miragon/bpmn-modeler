import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import editorSheetOrder, {
    EDITOR_SHEET_ORDER,
    editorSheetModule,
    isScriptStyleImport,
    sheetOrderFailures,
} from "../scripts/editorSheetOrder.mjs";

type ResolvedId = { id: string } | null;
interface PluginContext {
    resolve(source: string, importer?: string, options?: object): Promise<ResolvedId>;
    error(message: string): never;
}
interface SheetOrderHooks {
    apply: string;
    enforce: string;
    buildStart(this: PluginContext): void;
    resolveId(
        this: PluginContext,
        source: string,
        importer: string | undefined,
        options: object,
    ): Promise<string | ResolvedId>;
    load(this: PluginContext, id: string): string | null;
    transform(this: PluginContext, code: string, id: string): string | null;
    buildEnd(this: PluginContext, error?: Error): Promise<void>;
}

const ROOT_ENTRY = "/package/src/index.ts";

describe("editor sheet order", () => {
    describe("failures", () => {
        it("passes when every sheet a script imports is listed and every row is imported", () => {
            expect(
                sheetOrderFailures({
                    listedSheets: ["./styles/a.css", "../lib/b.css"],
                    importedSheets: new Map([
                        ["../lib/b.css", "../lib/index.ts"],
                        ["./styles/a.css", "./index.ts"],
                    ]),
                }),
            ).toEqual([]);
        });

        it("names the sheet the list is missing and the script that imports it", () => {
            const failures = sheetOrderFailures({
                listedSheets: ["./styles/a.css"],
                importedSheets: new Map([
                    ["./styles/a.css", "./index.ts"],
                    ["../lib/new.css", "../lib/index.ts"],
                ]),
            });

            expect(failures).toHaveLength(1);
            expect(failures[0]).toContain("../lib/new.css");
            expect(failures[0]).toContain("../lib/index.ts");
            expect(failures[0]).toContain("EDITOR_SHEET_ORDER");
        });

        it("names a list row no script imports any more", () => {
            const failures = sheetOrderFailures({
                listedSheets: ["./styles/a.css", "./styles/gone.css"],
                importedSheets: new Map([["./styles/a.css", "./index.ts"]]),
            });

            expect(failures).toHaveLength(1);
            expect(failures[0]).toContain("./styles/gone.css");
            expect(failures[0]).toMatch(/no script imports/);
        });
    });

    describe("which imports it takes over", () => {
        it.each([
            ["./a.css", "/package/src/index.ts"],
            ["@scope/lib/sheet.css", "/package/src/feature.tsx"],
            ["./a.css", "/package/scripts/tool.mjs"],
            ["./a.css", "/package/legacy.js"],
        ])("takes over %s imported from %s", (source, importer) => {
            expect(isScriptStyleImport(source, importer)).toBe(true);
        });

        it.each([
            ["a sheet's own @import", "./a.css", "/package/src/styles/b.css"],
            ["a sheet read as a string", "./a.css?inline", "/package/src/index.ts"],
            ["a script", "./a.ts", "/package/src/index.ts"],
            ["an entry", "./a.css", undefined],
        ])("leaves %s alone", (_kind, source, importer) => {
            expect(isScriptStyleImport(source, importer)).toBe(false);
        });
    });

    it("imports the rows in list order", () => {
        expect(editorSheetModule(["./b.css", "pkg/a.css"])).toBe(
            'import "./b.css";\nimport "pkg/a.css";',
        );
    });

    it("lists each sheet once", () => {
        expect(new Set(EDITOR_SHEET_ORDER).size).toBe(EDITOR_SHEET_ORDER.length);
    });

    // Source consumers take the order from these entries' imports, the npm build from the list.
    it.each(["index.ts", "lint.ts"])("keeps %s's sheet imports in list order", (entry) => {
        const source = readFileSync(join(__dirname, entry), "utf8");
        const positions = [...source.matchAll(/^import\s+"([^"]+\.css)";/gm)].map(([, sheet]) =>
            EDITOR_SHEET_ORDER.indexOf(sheet),
        );

        expect(positions.length).toBeGreaterThan(0);
        expect(positions).not.toContain(-1);
        expect(positions).toEqual([...positions].sort((left, right) => left - right));
    });

    describe("plugin", () => {
        function build(sheets: string[]) {
            const plugin = editorSheetOrder({
                rootEntry: ROOT_ENTRY,
                sheets,
            }) as unknown as SheetOrderHooks;
            const context: PluginContext = {
                async resolve(source, importer) {
                    if (!importer || source.endsWith("missing.css")) return null;
                    return { id: resolve(dirname(importer), source) };
                },
                error(message) {
                    throw new Error(message);
                },
            };
            plugin.buildStart.call(context);
            return { plugin, context };
        }

        it("runs before Vite's own resolution and only in a build", () => {
            const { plugin } = build([]);

            expect(plugin.apply).toBe("build");
            expect(plugin.enforce).toBe("pre");
        });

        it("empties a script's sheet import and pins the list into the root entry", async () => {
            const { plugin, context } = build(["./a.css", "../../lib/b.css"]);

            const stripped = await plugin.resolveId.call(context, "./a.css", ROOT_ENTRY, {});
            expect(typeof stripped).toBe("string");
            expect(plugin.load.call(context, stripped as string)).toBe("");

            const rooted = plugin.transform.call(context, "export {};", ROOT_ENTRY) as string;
            const [pinImport] = rooted.split("\n");
            const pinned = JSON.parse(/^import (".+");$/.exec(pinImport)?.[1] as string) as string;
            expect(plugin.load.call(context, pinned)).toBe(
                'import "./a.css";\nimport "../../lib/b.css";',
            );
            expect(await plugin.resolveId.call(context, "../../lib/b.css", pinned, {})).toEqual({
                id: "/lib/b.css",
            });

            expect(plugin.transform.call(context, "export {};", "/package/src/other.ts")).toBe(
                null,
            );
            expect(await plugin.resolveId.call(context, "./b.ts", ROOT_ENTRY, {})).toBe(null);
        });

        it("passes a build whose imports match the list", async () => {
            const { plugin, context } = build(["./a.css", "../../lib/b.css"]);
            plugin.transform.call(context, "export {};", ROOT_ENTRY);
            await plugin.resolveId.call(context, "./a.css", ROOT_ENTRY, {});
            await plugin.resolveId.call(context, "./b.css", "/lib/index.ts", {});

            await expect(plugin.buildEnd.call(context)).resolves.toBeUndefined();
        });

        it("records a sheet imported through an alias under the path the alias resolves to", async () => {
            const { plugin, context } = build(["../../lib/b.css"]);
            const resolvePath = context.resolve;
            // An alias plugin resolves the mapped path again, which re-enters this plugin.
            context.resolve = async (source, importer, options) =>
                source.startsWith("@lib/")
                    ? ({
                          id: (await plugin.resolveId.call(
                              { ...context, resolve: resolvePath },
                              source.replace("@lib/", "/lib/"),
                              importer,
                              {},
                          )) as string,
                      } as ResolvedId)
                    : resolvePath(source, importer, options);
            plugin.transform.call(context, "export {};", ROOT_ENTRY);
            await plugin.resolveId.call(context, "@lib/b.css", ROOT_ENTRY, {});

            await expect(plugin.buildEnd.call(context)).resolves.toBeUndefined();
        });

        it("fails a build that imports a sheet the list is missing", async () => {
            const { plugin, context } = build(["./a.css"]);
            plugin.transform.call(context, "export {};", ROOT_ENTRY);
            await plugin.resolveId.call(context, "./a.css", ROOT_ENTRY, {});
            await plugin.resolveId.call(context, "./new.css", "/lib/index.ts", {});

            await expect(plugin.buildEnd.call(context)).rejects.toThrow(
                /\.\.\/\.\.\/lib\/new\.css.*\.\.\/\.\.\/lib\/index\.ts/,
            );
        });

        it("fails a build in which no script imports a listed sheet", async () => {
            const { plugin, context } = build(["./a.css", "./gone.css"]);
            plugin.transform.call(context, "export {};", ROOT_ENTRY);
            await plugin.resolveId.call(context, "./a.css", ROOT_ENTRY, {});

            await expect(plugin.buildEnd.call(context)).rejects.toThrow(/\.\/gone\.css/);
        });

        it("leaves a script's sheet import that does not resolve to Vite's own error", async () => {
            const { plugin, context } = build(["./a.css"]);

            expect(await plugin.resolveId.call(context, "./missing.css", ROOT_ENTRY, {})).toBe(
                null,
            );
        });

        it("resolves the pinned list module to itself", async () => {
            const { plugin, context } = build(["./a.css"]);
            const rooted = plugin.transform.call(context, "export {};", ROOT_ENTRY) as string;
            const pinned = JSON.parse(/^import (".+");/.exec(rooted)?.[1] as string) as string;

            expect(await plugin.resolveId.call(context, pinned, ROOT_ENTRY, {})).toBe(pinned);
        });

        it("fails a build in which a listed sheet does not resolve", async () => {
            const { plugin, context } = build(["./missing.css"]);
            plugin.transform.call(context, "export {};", ROOT_ENTRY);

            await expect(plugin.buildEnd.call(context)).rejects.toThrow(/\.\/missing\.css/);
        });

        it("fails a build that never reached the root entry", async () => {
            const { plugin, context } = build(["./a.css"]);
            await plugin.resolveId.call(context, "./a.css", "/package/src/other.ts", {});

            await expect(plugin.buildEnd.call(context)).rejects.toThrow(/index\.ts/);
        });

        it("leaves a build that already failed to report its own error", async () => {
            const { plugin, context } = build(["./gone.css"]);

            await expect(
                plugin.buildEnd.call(context, new Error("earlier")),
            ).resolves.toBeUndefined();
        });

        it("starts each build with no imports seen", async () => {
            const { plugin, context } = build(["./a.css"]);
            await plugin.resolveId.call(context, "./new.css", ROOT_ENTRY, {});
            plugin.buildStart.call(context);
            plugin.transform.call(context, "export {};", ROOT_ENTRY);
            await plugin.resolveId.call(context, "./a.css", ROOT_ENTRY, {});

            await expect(plugin.buildEnd.call(context)).resolves.toBeUndefined();
        });
    });
});
