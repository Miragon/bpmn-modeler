import type { TypeAliasBody } from "@miragon/architecture-testing/domain";
import { describe, expect, it } from "vitest";

import { equalAliasGroups, type TypeAliasSource } from "./equalTypeAliases";

function alias(name: string, shape: string, fields: Partial<TypeAliasBody> = {}): TypeAliasBody {
    return { name, line: 1, nodes: 8, shape, stringLiteralsOnly: false, ...fields };
}

function source(path: string, ...typeAliases: TypeAliasBody[]): TypeAliasSource {
    return { path, typeAliases };
}

describe("the equal type alias groups", () => {
    it("hold the aliases of one shape in two or more files, in path and line order", () => {
        const groups = equalAliasGroups([
            source("b/y.ts", alias("RevealPayload", "S", { line: 9 }), alias("Other", "T")),
            source(
                "a/x.ts",
                alias("Reveal", "S", { line: 3 }),
                alias("RevealAgain", "S", { line: 2 }),
            ),
        ]);

        expect(groups).toEqual([
            {
                occurrences: [
                    { path: "a/x.ts", line: 2, name: "RevealAgain" },
                    { path: "a/x.ts", line: 3, name: "Reveal" },
                    { path: "b/y.ts", line: 9, name: "RevealPayload" },
                ],
            },
        ]);
    });

    it.each([
        { case: "a type of 7 nodes", fields: { nodes: 7 }, groups: 0 },
        { case: "a type of 8 nodes", fields: { nodes: 8 }, groups: 1 },
        { case: "a union of string literals", fields: { stringLiteralsOnly: true }, groups: 0 },
    ])("find $groups group for $case", ({ fields, groups }) => {
        expect(
            equalAliasGroups([
                source("a/x.ts", alias("Left", "S", fields)),
                source("b/y.ts", alias("Right", "S", fields)),
            ]),
        ).toHaveLength(groups);
    });

    it("find none for a shape written twice in one file", () => {
        expect(
            equalAliasGroups([source("a/x.ts", alias("Left", "S"), alias("Right", "S"))]),
        ).toEqual([]);
    });
});
