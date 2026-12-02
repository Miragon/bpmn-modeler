import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { domOnlyReferences, readDomOnlyReferences } from "./domGlobals";
import { readTypeProgram } from "./typeProgram";

// A made-up tree outside the repo finds no `@types` by walking up, so the installed ones are named.
const TYPE_ROOTS = [
    dirname(dirname(createRequire(__filename).resolve("@types/node/package.json"))),
];

describe("DOM-only globals", () => {
    let root: string;

    const write = (path: string, content: object | string): void => {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(
            join(root, path),
            typeof content === "string" ? content : JSON.stringify(content),
        );
    };

    /** `src/domain/rule.ts` in a workspace that compiles with `lib` and `types`. */
    const referencesIn = (
        text: string,
        compilerOptions: object = { lib: ["ES2022", "DOM"], types: [] },
    ): string[] => {
        write("ws/tsconfig.json", {
            compilerOptions: { strict: true, typeRoots: TYPE_ROOTS, ...compilerOptions },
            include: ["src/**/*.ts"],
        });
        write("ws/src/domain/rule.ts", text);
        const file = join(root, "ws/src/domain/rule.ts");
        return domOnlyReferences(readTypeProgram(join(root, "ws/tsconfig.json")), [file]).map(
            ({ line, name }) => `${line}: ${name}`,
        );
    };

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), "dom-globals-"));
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    it.each([
        { case: "a DOM global read as a value", text: "export const title = document.title;" },
        {
            case: "a DOM-only type",
            text: "export function key(event: KeyboardEvent): string { return event.key; }",
        },
        { case: "a DOM global in a type query", text: "export type Page = typeof window;" },
        {
            case: "a DOM global read through globalThis",
            text: "export const d = globalThis.document;",
        },
        { case: "a DOM global in a shorthand property", text: "export const page = { window };" },
        {
            case: "a DOM global destructured from globalThis",
            text: "const { document } = globalThis;\nexport const title = document.title;",
        },
    ])("reports $case", ({ text }) => {
        expect(referencesIn(text)).toHaveLength(1);
    });

    it("reports each reference with its line and name", () => {
        expect(
            referencesIn(
                "export const title = document.title;\nexport type Key = KeyboardEvent | MouseEvent;",
            ),
        ).toEqual(["1: document", "2: KeyboardEvent", "2: MouseEvent"]);
    });

    it.each([
        {
            case: "a local declaration that shares a DOM name",
            text: "interface Element { id: string }\nexport const byId = (element: Element): string => element.id;",
        },
        {
            case: "a parameter that shares a DOM name",
            text: "export function save(document: string): string { return document; }",
        },
        {
            case: "a property name that shares a DOM name",
            text: 'export const kind = { window: 1 }.window;\nexport const verb = "document/save";',
        },
        {
            case: "a name destructured from a local object",
            text: "const { document } = { document: 1 };\nexport const page = document;",
        },
        {
            case: "a name no file declares",
            text: "export function count(): number { return arguments.length; }",
        },
        {
            case: "a regex literal and a comment",
            text: "// document and window\nexport const page = /\\b(document|window)\\b/;",
        },
        {
            case: "a member of a DOM type the file reaches through an import, not a global",
            text: 'import type { Shape } from "../shape";\nexport const fill = (shape: Shape): string => shape.style.fill;',
        },
    ])("passes $case", ({ text }) => {
        write("ws/src/shape.ts", "export type Shape = SVGElement;");

        expect(referencesIn(text)).toEqual([]);
    });

    it("reads only the files it is given", () => {
        write("ws/src/shape.ts", "export const page = window;");

        expect(referencesIn('export { page } from "../shape";')).toEqual([]);
    });

    it("fails on a file the program does not hold", () => {
        write("ws/tsconfig.json", { include: ["src/**/*.ts"] });
        write("ws/src/rule.ts", "export {};");

        expect(() =>
            domOnlyReferences(readTypeProgram(join(root, "ws/tsconfig.json")), [
                join(root, "ws/other.ts"),
            ]),
        ).toThrow(/other\.ts is not in the program/);
    });

    it("passes every global in a program without the DOM lib", () => {
        expect(referencesIn("export const title = document.title;", { lib: ["ES2022"] })).toEqual(
            [],
        );
    });

    // The workspace's own `types` decide: a global Node also declares is not DOM-only.
    describe("with the Node types the workspace loads", () => {
        const NODE_AND_DOM_GLOBALS =
            'export const agent = navigator.userAgent;\nexport type Signal = Event;\nexport const link = new URL("a:b");';

        it("passes navigator, Event and URL, which Node declares too", () => {
            expect(
                referencesIn(NODE_AND_DOM_GLOBALS, { lib: ["ES2022", "DOM"], types: ["node"] }),
            ).toEqual([]);
        });

        it("reports them in a program without the Node types", () => {
            expect(referencesIn(NODE_AND_DOM_GLOBALS)).toEqual([
                "1: navigator",
                "2: Event",
                "3: URL",
            ]);
        });

        it("still reports a global only the DOM declares", () => {
            expect(
                referencesIn("export const title = document.title;", {
                    lib: ["ES2022", "DOM"],
                    types: ["node"],
                }),
            ).toEqual(["1: document"]);
        });
    });

    describe("readDomOnlyReferences", () => {
        const domainFile = (dir: string): string => join(root, dir, "src/domain/rule.ts");

        beforeEach(() => {
            write("tsconfig.base.json", {
                compilerOptions: { strict: true, typeRoots: TYPE_ROOTS, types: [] },
            });
        });

        it("reads each file in the program of the first config, root first, that compiles it", () => {
            write("app/tsconfig.json", {
                extends: "../tsconfig.base.json",
                files: [],
                references: [{ path: "./tsconfig.app.json" }, { path: "./tsconfig.spec.json" }],
            });
            write("app/tsconfig.app.json", {
                extends: "./tsconfig.json",
                compilerOptions: { lib: ["ES2022", "DOM"] },
                include: ["src/**/*.ts"],
            });
            write("app/tsconfig.spec.json", {
                extends: "./tsconfig.json",
                compilerOptions: { lib: ["ES2022"] },
                include: ["src/**/*.ts"],
            });
            write("app/src/domain/rule.ts", "export const title = document.title;");

            expect(readDomOnlyReferences(join(root, "app"), [domainFile("app")])).toEqual([
                { file: domainFile("app"), line: 1, name: "document" },
            ]);
        });

        it("reports nothing for a workspace whose config leaves the DOM out", () => {
            write("lib/tsconfig.json", {
                extends: "../tsconfig.base.json",
                compilerOptions: { lib: ["ES2022"] },
                include: ["src/**/*.ts"],
            });
            write("lib/src/domain/rule.ts", "export const title = 1;");

            expect(readDomOnlyReferences(join(root, "lib"), [domainFile("lib")])).toEqual([]);
        });

        it.each([
            {
                case: "a file no config compiles",
                config: { extends: "../tsconfig.base.json", include: ["other/**/*.ts"] },
                error: /rule\.ts: no config compiles it/,
            },
            {
                case: "a config the compiler refuses",
                config: { extends: "../tsconfig.base.json", compilerOptions: { lib: ["DOMM"] } },
                error: /tsconfig\.json/,
            },
        ])("fails on $case, as no program answers for it", ({ config, error }) => {
            write("bad/tsconfig.json", config);
            write("bad/src/domain/rule.ts", "export const title = document.title;");

            expect(() => readDomOnlyReferences(join(root, "bad"), [domainFile("bad")])).toThrow(
                error,
            );
        });

        it("fails on a workspace without a tsconfig", () => {
            write("bare/src/domain/rule.ts", "export const title = 1;");

            expect(() => readDomOnlyReferences(join(root, "bare"), [domainFile("bare")])).toThrow(
                /no config compiles/,
            );
        });
    });
});
