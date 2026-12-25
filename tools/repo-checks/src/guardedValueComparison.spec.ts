import {
    exceptionsWithoutIssue,
    guardedValueComparisons,
    type KnownException,
    readTypeProgram,
    requireMatches,
    staleExceptions,
    unexcusedViolations,
} from "@miragon/architecture-testing";
import { join, normalize, relative } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { lintedFiles } from "./lint/adapter/out/oxlint";

/**
 * A guarded type's rules live in its home module; elsewhere code asks the home instead of
 * comparing the value (docs/adr/architecture-enforcement.md#architecture-tests).
 */
const REPO_ROOT = normalize(join(__dirname, "../../.."));

const GUARDED_TYPES = [
    {
        name: "ReferenceKind",
        module: "libs/modeler-types/src/references/domain/referenceKind.ts",
        fix: "add a capability to its home and ask it, or look the kind up in a Record<ReferenceKind, …>",
    },
    {
        name: "Engine",
        module: "libs/modeler-types/src/engine/domain/engine.ts",
        fix: "add a capability to its home and ask it",
    },
    {
        name: "SurfaceMode",
        module: "libs/modeler-types/src/surface/domain/surfaceMode.ts",
        fix: "add a capability to its home and ask it, or look the mode up in a Record<SurfaceMode, …>",
    },
    {
        name: "DiffOrigin",
        module: "libs/modeler-types/src/diff/domain/diff.ts",
        fix: "add a capability to its home and ask it, or look the origin up in a Record<DiffOrigin, …>",
    },
    {
        name: "PageVisibility",
        module: "libs/modeler-core/src/kernel/domain/pageVisibility.ts",
        fix: "add a rule to its home and ask it",
    },
];

/** `from` names the file, `to` the guarded type. */
const EXCEPTIONS: readonly KnownException[] = [];

const WHOLE_REPO_PROGRAM_MS = 120_000;

describe("guarded value comparisons", () => {
    let comparisons: { from: string; to: string; line: number }[];

    beforeAll(() => {
        const files = requireMatches(
            "TypeScript files Oxlint lints",
            lintedFiles(REPO_ROOT).filter((path) => /\.[cm]?tsx?$/.test(path)),
        ).map((path) => join(REPO_ROOT, path));
        comparisons = guardedValueComparisons(
            readTypeProgram(join(REPO_ROOT, "tsconfig.base.json"), { files }),
            GUARDED_TYPES.map((type) => ({ ...type, module: join(REPO_ROOT, type.module) })),
            files,
        ).map(({ file, line, typeName }) => ({
            from: relative(REPO_ROOT, file),
            to: typeName,
            line,
        }));
    }, WHOLE_REPO_PROGRAM_MS);

    it("stay in the home of the type", () => {
        expect(
            unexcusedViolations(comparisons, EXCEPTIONS).map(({ from, to, line }) => {
                const guarded = GUARDED_TYPES.find(({ name }) => name === to);
                return `${from}:${line} compares ${to} outside ${guarded?.module}; ${guarded?.fix}`;
            }),
        ).toEqual([]);
    });

    it("have no exception nothing needs or that names no issue", () => {
        expect(staleExceptions(comparisons, EXCEPTIONS)).toEqual([]);
        expect(exceptionsWithoutIssue(EXCEPTIONS)).toEqual([]);
    });
});
