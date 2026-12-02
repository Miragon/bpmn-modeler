import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readModulePurity } from "./readModulePurity";

describe("readModulePurity", () => {
    let root: string;

    const write = (path: string, content: object | string): void => {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(
            join(root, path),
            typeof content === "string" ? content : JSON.stringify(content),
        );
    };

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), "module-purity-"));
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    it("reads the manifests, the compiler programs, the sources and the path aliases of the repo, not the kinds", () => {
        write("package.json", { workspaces: ["libs/*", "docs"] });
        write("tsconfig.base.json", {
            compilerOptions: {
                lib: ["ES2021", "DOM"],
                paths: {
                    "@x/diff": ["./libs/diff/src/index.ts"],
                    "@x/merge": ["./libs/merge/src/index.ts"],
                    "@x/shared": ["./libs/shared/src/index.ts"],
                    "@x/view": ["./libs/view/src/index.ts"],
                },
            },
        });
        write("libs/diff/package.json", { name: "@x/diff", architecture: "flat" });
        write("libs/diff/tsconfig.json", {
            extends: "../../tsconfig.base.json",
            compilerOptions: { lib: ["ESNext"] },
        });
        write("libs/diff/src/index.ts", "export const diff = 1;");
        write("libs/merge/package.json", { name: "@x/merge", architecture: "hexagonal" });
        write("libs/merge/tsconfig.json", {
            extends: "../../tsconfig.base.json",
            compilerOptions: { lib: ["ES2021"] },
        });
        write("libs/merge/src/index.ts", 'export * from "./stage/domain/merge";');
        write("libs/merge/src/stage/domain/merge.ts", 'export { diff } from "@x/diff";');
        write("libs/shared/package.json", { name: "@x/shared", architecture: "flat" });
        write("libs/shared/tsconfig.json", { extends: "../../tsconfig.base.json" });
        write("libs/shared/src/index.ts", "export {};");
        write("libs/view/package.json", { name: "@x/view", architecture: "flat" });
        write("libs/view/tsconfig.json", {
            extends: "../../tsconfig.base.json",
            compilerOptions: { lib: ["ES2021"] },
        });
        write("libs/view/src/index.ts", 'export type { Props } from "./jsx";');
        write("libs/view/src/jsx.d.ts", '/// <reference lib="dom" />\nexport type Props = {};');
        write("docs/package.json", { name: "docs", architecture: "flat" });
        const isPureModule = readModulePurity(root);

        expect(
            ["@x/diff", "@x/merge", "@x/shared", "@x/view", "docs"].filter(isPureModule),
        ).toEqual(["@x/diff", "@x/merge"]);
    });
});
