import { describe, expect, it } from "vitest";

import { filesReaching } from "./fileReach";
import { isHostModule } from "../adapter/out/hostReach";
import { buildImportGraph } from "../service/buildImportGraph";

describe("filesReaching", () => {
    it("marks every file that reaches a target through resolved imports", () => {
        const graph = buildImportGraph([
            { path: "kernel/infrastructure/FetchHttpClient.ts", text: 'import "node:http";' },
            {
                path: "deployment/DeploymentFeature.ts",
                text: 'import "../kernel/infrastructure/FetchHttpClient";',
            },
            { path: "index.ts", text: 'export * from "./deployment/DeploymentFeature";' },
            { path: "deployment/domain/envRef.ts", text: 'import "path";' },
            { path: "deployment/domain/cycle.ts", text: 'import "./envRef";\nimport "./cycle";' },
        ]);

        expect([...filesReaching(graph, isHostModule)].sort()).toEqual([
            "deployment/DeploymentFeature.ts",
            "index.ts",
            "kernel/infrastructure/FetchHttpClient.ts",
        ]);
    });

    it("ignores a target named only in a comment", () => {
        const graph = buildImportGraph([
            { path: "service/A.ts", text: '// import * as vscode from "vscode";\nexport {};' },
        ]);

        expect(filesReaching(graph, isHostModule)).toEqual(new Set());
    });
});
