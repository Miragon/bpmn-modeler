import { describe, expect, it } from "vitest";

import { buildImportGraph } from "../service/buildImportGraph";
import { unresolvedRelativeImports } from "./importGraph";

describe("unresolvedRelativeImports", () => {
    it("lists relative imports that resolve to nothing, assets aside", () => {
        const graph = buildImportGraph([
            {
                path: "a.ts",
                text: [
                    'import "./b";',
                    'import "./theme.css";',
                    'import data from "./data.json";',
                    'import "./missing";',
                    'import "bpmn-js";',
                ].join("\n"),
            },
            { path: "b.ts", text: "" },
        ]);

        expect(unresolvedRelativeImports(graph, [".css", ".json"])).toEqual([
            { from: "a.ts", specifier: "./missing", typeOnly: false, line: 4 },
        ]);
    });
});
