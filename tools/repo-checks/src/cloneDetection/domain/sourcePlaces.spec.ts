import { describe, expect, it } from "vitest";

import { spansFiles, spansWorkspaces } from "./sourcePlaces";

const WORKSPACES = ["apps/host", "libs/core", "libs/core-testing"];

describe("spansWorkspaces", () => {
    it.each([
        {
            case: "two workspaces",
            paths: ["apps/host/src/a.ts", "libs/core/src/a.ts"],
            spans: true,
        },
        {
            case: "a workspace and one whose name it starts",
            paths: ["libs/core/src/a.ts", "libs/core-testing/src/a.ts"],
            spans: true,
        },
        {
            case: "a workspace and a folder outside every workspace",
            paths: ["libs/core/src/a.ts", "scripts/a.mjs"],
            spans: true,
        },
        {
            case: "two top-level folders outside every workspace",
            paths: [".github/scripts/a.mjs", "scripts/a.mjs"],
            spans: true,
        },
        {
            case: "two files of one workspace",
            paths: ["libs/core/src/a.ts", "libs/core/src/x/b.ts", "libs/core/src/a.ts"],
            spans: false,
        },
        {
            case: "two files of one top-level folder outside every workspace",
            paths: [".github/scripts/a.mjs", ".github/actions/b.mjs"],
            spans: false,
        },
        { case: "two files at the root", paths: ["a.mjs", "b.mjs"], spans: false },
        { case: "one file", paths: ["libs/core/src/a.ts"], spans: false },
    ])("is $spans for $case", ({ paths, spans }) => {
        expect(spansWorkspaces(paths, WORKSPACES)).toBe(spans);
    });
});

describe("spansFiles", () => {
    it.each([
        { paths: ["a/x.ts", "a/y.ts"], spans: true },
        { paths: ["a/x.ts", "a/x.ts"], spans: false },
        { paths: ["a/x.ts"], spans: false },
    ])("is $spans for $paths", ({ paths, spans }) => {
        expect(spansFiles(paths)).toBe(spans);
    });
});
