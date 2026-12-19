import type { SpecHelperCalls } from "@miragon/architecture-testing/domain";
import { describe, expect, it } from "vitest";

import type { FilePin } from "../../repeatedValueSets/domain/repeatedValueSets";
import { pinnedTogether } from "./pinnedFiles";

const CONTRACT = { file: "kit/contract.ts", name: "describeContract" };
const OTHER_CONTRACT = { file: "kit/contract.ts", name: "describeOther" };

function spec(path: string, importedFiles: string[], ...helpers: (typeof CONTRACT)[]) {
    return { path, importedFiles: [...importedFiles, "kit/contract.ts"], helpers };
}

interface Case {
    readonly case: string;
    readonly typePins?: readonly FilePin[];
    readonly specHelperCalls?: readonly SpecHelperCalls[];
    readonly paths: readonly string[];
}

describe("pinnedTogether", () => {
    it.each<Case>([
        {
            case: "a type equality pin from the first to the second",
            typePins: [{ path: "a.ts", pinnedPath: "b.ts" }],
            paths: ["a.ts", "b.ts"],
        },
        {
            case: "a type equality pin from the second to the first",
            typePins: [{ path: "b.ts", pinnedPath: "a.ts" }],
            paths: ["a.ts", "b.ts", "a.ts"],
        },
        {
            case: "a chain of type equality pins over three files",
            typePins: [
                { path: "c.ts", pinnedPath: "b.ts" },
                { path: "a.ts", pinnedPath: "b.ts" },
            ],
            paths: ["a.ts", "b.ts", "c.ts"],
        },
        {
            case: "two specs that each import one file and call one helper",
            specHelperCalls: [
                spec("a.spec.ts", ["a.ts"], CONTRACT),
                spec("b.spec.ts", ["b.ts"], OTHER_CONTRACT, CONTRACT),
            ],
            paths: ["a.ts", "b.ts"],
        },
        {
            case: "a spec that imports both files beside one that imports the first",
            specHelperCalls: [
                spec("a.spec.ts", ["a.ts"], CONTRACT),
                spec("both.spec.ts", ["a.ts", "b.ts"], CONTRACT),
            ],
            paths: ["a.ts", "b.ts"],
        },
        {
            case: "a spec that imports both files beside one that imports the second",
            specHelperCalls: [
                spec("both.spec.ts", ["a.ts", "b.ts"], CONTRACT),
                spec("b.spec.ts", ["b.ts"], CONTRACT),
            ],
            paths: ["a.ts", "b.ts"],
        },
        {
            case: "a type equality pin and a shared helper over three files",
            typePins: [{ path: "a.ts", pinnedPath: "b.ts" }],
            specHelperCalls: [
                spec("b.spec.ts", ["b.ts"], CONTRACT),
                spec("c.spec.ts", ["c.ts"], CONTRACT),
            ],
            paths: ["a.ts", "b.ts", "c.ts"],
        },
    ])("links the files of $case", ({ typePins = [], specHelperCalls = [], paths }) => {
        expect(pinnedTogether({ typePins, specHelperCalls })(paths)).toBe(true);
    });

    it.each<Case>([
        { case: "no pin", paths: ["a.ts", "b.ts"] },
        {
            case: "a type equality pin to a third file",
            typePins: [{ path: "a.ts", pinnedPath: "c.ts" }],
            paths: ["a.ts", "b.ts"],
        },
        {
            case: "a type equality pin between two of three files",
            typePins: [{ path: "a.ts", pinnedPath: "b.ts" }],
            paths: ["a.ts", "b.ts", "c.ts"],
        },
        {
            case: "one spec that imports both files and calls a helper",
            specHelperCalls: [spec("both.spec.ts", ["a.ts", "b.ts"], CONTRACT)],
            paths: ["a.ts", "b.ts"],
        },
        {
            case: "two specs that call two helpers",
            specHelperCalls: [
                spec("a.spec.ts", ["a.ts"], CONTRACT),
                spec("b.spec.ts", ["b.ts"], OTHER_CONTRACT),
            ],
            paths: ["a.ts", "b.ts"],
        },
        {
            case: "two specs that call a helper of the same name from two files",
            specHelperCalls: [
                spec("a.spec.ts", ["a.ts"], CONTRACT),
                spec("b.spec.ts", ["b.ts"], { ...CONTRACT, file: "kit/other.ts" }),
            ],
            paths: ["a.ts", "b.ts"],
        },
        {
            case: "a helper's own file and a file two specs run it against",
            specHelperCalls: [
                spec("a.spec.ts", ["a.ts"], CONTRACT),
                spec("b.spec.ts", ["b.ts"], CONTRACT),
            ],
            paths: ["a.ts", "kit/contract.ts"],
        },
        {
            case: "one file",
            typePins: [{ path: "a.ts", pinnedPath: "a.ts" }],
            paths: ["a.ts", "a.ts"],
        },
    ])("does not link the files of $case", ({ typePins = [], specHelperCalls = [], paths }) => {
        expect(pinnedTogether({ typePins, specHelperCalls })(paths)).toBe(false);
    });
});
