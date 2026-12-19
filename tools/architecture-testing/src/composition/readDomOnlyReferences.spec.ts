import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readDomOnlyReferences } from "./readDomOnlyReferences";

// A made-up tree outside the repo finds no `@types` by walking up, so the installed ones are named.
const TYPE_ROOTS = [
    dirname(dirname(createRequire(__filename).resolve("@types/node/package.json"))),
];

describe("readDomOnlyReferences", () => {
    let root: string;

    const write = (path: string, content: object | string): void => {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(
            join(root, path),
            typeof content === "string" ? content : JSON.stringify(content),
        );
    };

    const domainFile = (dir: string): string => join(root, dir, "src/domain/rule.ts");

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), "dom-globals-"));
        write("tsconfig.base.json", {
            compilerOptions: { strict: true, typeRoots: TYPE_ROOTS, types: [] },
        });
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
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

        expect(() => readDomOnlyReferences(join(root, "bad"), [domainFile("bad")])).toThrow(error);
    });

    it("fails on a workspace without a tsconfig", () => {
        write("bare/src/domain/rule.ts", "export const title = 1;");

        expect(() => readDomOnlyReferences(join(root, "bare"), [domainFile("bare")])).toThrow(
            /no config compiles/,
        );
    });
});
