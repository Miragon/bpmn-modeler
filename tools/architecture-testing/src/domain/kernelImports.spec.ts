import { describe, expect, it } from "vitest";

import { buildImportGraph } from "../service/buildImportGraph";
import { kernelImportViolations } from "./kernelImports";
import type { Workspace } from "./workspace";

const WORKSPACES: readonly Workspace[] = [
    { name: "@x/modeler", dir: "packages/modeler" },
    { name: "@x/types", dir: "libs/types" },
    { name: "@x/layout", dir: "libs/layout" },
];

// One level deep, so the vitest-target check reads these specifiers as inside this workspace.
const TREE = [
    { path: "kernel/names.ts", text: "" },
    { path: "editor/publicApi.ts", text: "" },
    { path: "composition/preset.ts", text: "" },
];

function violationsOf(
    path: string,
    text: string,
    kernelLibraries: readonly string[] = ["@x/types"],
): string[] {
    return kernelImportViolations(
        buildImportGraph([...TREE, { path, text }]),
        WORKSPACES,
        kernelLibraries,
    ).map(({ from, specifier, to }) => `${from} -> ${to ?? specifier}`);
}

describe("kernelImportViolations", () => {
    it.each([
        ["a kernel file", 'import { NAME } from "./names";'],
        ["a kernel library", 'import type { Engine } from "@x/types";'],
        ["a kernel library by a subpath", 'import type { Engine } from "@x/types/domain";'],
        ["an npm package", 'import type Canvas from "diagram-js/lib/core/Canvas";'],
        ["a platform module, left to the host rules", 'import { readFileSync } from "node:fs";'],
        ["an unresolved relative import, left to the resolution rule", 'import "./missing";'],
    ])("passes a kernel file that imports %s", (_name, text) => {
        expect(violationsOf("kernel/x.ts", text)).toEqual([]);
    });

    it.each([
        [
            "a file outside kernel/, even type-only",
            'import type { Handle } from "../editor/publicApi";',
            "kernel/x.ts -> editor/publicApi.ts",
        ],
        [
            "composition",
            'import { preset } from "../composition/preset";',
            "kernel/x.ts -> composition/preset.ts",
        ],
        [
            "a workspace that is no kernel library",
            'import { LAYOUT } from "@x/layout";',
            "kernel/x.ts -> @x/layout",
        ],
        [
            "a subpath of a workspace that is no kernel library",
            'import type { Layout } from "@x/layout/domain";',
            "kernel/x.ts -> @x/layout/domain",
        ],
        [
            "its own workspace by name",
            'import { createModeler } from "@x/modeler";',
            "kernel/x.ts -> @x/modeler",
        ],
    ])("flags a kernel file that imports %s", (_name, text, violation) => {
        expect(violationsOf("kernel/x.ts", text)).toEqual([violation]);
    });

    it("flags every workspace when the kernel has no library", () => {
        expect(violationsOf("kernel/x.ts", 'import "@x/types";', [])).toEqual([
            "kernel/x.ts -> @x/types",
        ]);
    });

    it("reads every folder below kernel/", () => {
        expect(
            violationsOf("kernel/service/x.ts", 'import "../names";\nimport "@x/layout";'),
        ).toEqual(["kernel/service/x.ts -> @x/layout"]);
    });

    it.each([
        ["a feature", "editor/x.ts", 'import "../composition/preset";\nimport "@x/layout";'],
        ["a kernel folder below the root", "editor/kernel/x.ts", 'import "../publicApi";'],
        ["a folder that only starts with kernel", "kernelTools/x.ts", 'import "@x/layout";'],
    ])("ignores %s", (_name, path, text) => {
        expect(violationsOf(path, text)).toEqual([]);
    });
});
