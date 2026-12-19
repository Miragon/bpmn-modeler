import { describe, expect, it } from "vitest";

import type { SourceFile } from "../domain/sourceFile";
import { findSpecHelperCalls } from "./specHelperCalls";

const KIT: readonly SourceFile[] = [
    {
        path: "kit/storeContract.ts",
        text: "export function describeStoreContract(make) {}\nexport function describeOther() {}",
    },
    { path: "kit/index.ts", text: 'export { describeStoreContract } from "./storeContract";' },
    { path: "a/store.ts", text: "export class Store {}\nexport type Entry = string;" },
    { path: "a/clock.ts", text: "export default class Clock {}" },
];

const IMPORTS = [
    'import { describe } from "vitest";',
    'import { describeStoreContract as describeContract } from "../kit";',
    'import Clock from "./clock";',
    'import type { Entry } from "./store";',
    'import { Store } from "./store";',
];

function callsIn(lines: readonly string[], path = "a/store.spec.ts") {
    return findSpecHelperCalls([...KIT, { path, text: lines.join("\n") }]);
}

describe("findSpecHelperCalls", () => {
    it("lists a spec with the helper it calls at its top level and the files it imports from", () => {
        expect(callsIn([...IMPORTS, "describeContract(() => new Store());"])).toEqual([
            {
                path: "a/store.spec.ts",
                importedFiles: ["a/clock.ts", "a/store.ts", "kit/storeContract.ts"],
                helpers: [{ file: "kit/storeContract.ts", name: "describeStoreContract" }],
            },
        ]);
    });

    it("lists a helper called twice once, and one imported through a path alias", () => {
        const calls = findSpecHelperCalls(
            [
                ...KIT,
                {
                    path: "b/other.spec.ts",
                    text: [
                        'import { describeStoreContract } from "@scope/kit";',
                        "describeStoreContract(() => 1);",
                        "describeStoreContract(() => 2);",
                    ].join("\n"),
                },
            ],
            { aliases: [{ pattern: "@scope/kit", targets: ["kit/index.ts"] }] },
        );

        expect(calls).toEqual([
            {
                path: "b/other.spec.ts",
                importedFiles: ["kit/storeContract.ts"],
                helpers: [{ file: "kit/storeContract.ts", name: "describeStoreContract" }],
            },
        ]);
    });

    it.each([
        ["a call of a function another package declares", ['describe("a store", () => {});']],
        [
            "a helper called inside a callback",
            ['describe("a store", () => {', "    describeContract(() => new Store());", "});"],
        ],
        ["a helper only handed over", ["const run = describeContract;"]],
        ["a helper called for its value", ["const suite = describeContract(() => new Store());"]],
        ["a helper awaited", ["await describeContract(() => new Store());"]],
        ["a function the spec declares", ["function local() {}", "local();"]],
        ["a method of an import", ["Store.create();"]],
    ])("lists no spec for %s", (_, statements) => {
        expect(callsIn([...IMPORTS, ...statements])).toEqual([]);
    });

    it("lists no file that is no spec", () => {
        expect(callsIn([...IMPORTS, "describeContract(() => new Store());"], "a/setup.ts")).toEqual(
            [],
        );
    });
});
