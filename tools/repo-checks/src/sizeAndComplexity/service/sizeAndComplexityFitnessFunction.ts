import { defineFitnessFunction, type FitnessFunction } from "../../fitness/domain/fitnessFunction";
import type { SourceMeasures } from "../../sourceFiles/port/SourceMeasures";
import {
    SIZE_AND_COMPLEXITY_GROUPS,
    SIZE_AND_COMPLEXITY_VALUES,
    sizeAndComplexityFindings,
} from "../domain/sizeAndComplexityFindings";
import { SIZE_AND_COMPLEXITY_EVIDENCE } from "./sizeAndComplexityEvidence";

export interface SizeAndComplexityPorts {
    readonly sources: SourceMeasures;
}

export function createSizeAndComplexityFitnessFunction({
    sources,
}: SizeAndComplexityPorts): FitnessFunction {
    return defineFitnessFunction({
        id: "size-and-complexity",
        version: 2,
        categories: { scope: "atomic", cadence: "triggered", result: "dynamic" },
        measures:
            "Per tracked TypeScript file (.ts, .tsx, .mts, .cts) of every workspace, without specs, declaration files and test folders: its code lines (cloc's definition: lines with at least one token that is not a comment) and the highest cyclomatic complexity of a function in it, as ESLint's complexity rule (classic variant) counts it. Functions, methods, constructors, accessors, class field initializers and static blocks start at 1 and add 1 per if, ?:, &&, ||, ??, logical assignment, loop, catch, case with a test, default value and ?.; a nested function counts on its own, top-level code and types not at all. Not measured: a module that runs no code, whose every top-level statement is an import, an export list, a type, or a const or default export whose value computes nothing (a literal, a name, a property read, or an array, object or template of those), such as a table of constants, a type-only file or a barrel. The trend follows both values over the stored snapshots.",
        reliesOn: {
            skill: "architecture",
            rule: "a service orchestrates; a rule lives in domain/, named after the rule",
        },
        misses: [
            "A rule in a small file, or one split over several files.",
            "Decisions spread over many small functions in one file: only the highest function's complexity is reported, so such a file shows by its code lines alone (mergeDecisionsClosure.ts at 7d0ea8174: highest 8 over 46 functions in 311 code lines).",
            "Kotlin, JavaScript and .mjs scripts: only TypeScript is read.",
            "A PR that leaves code lines and complexity unchanged adds no trend point, so the trend shows when a file changed size, not how often it changed.",
            "A rule written as data in a module that runs no code, such as a table that maps one value to another: the module is not measured, so its growth shows nowhere.",
            "A rule written in types, such as a conditional or mapped type, in a type-only file: the module is not measured, so its growth shows nowhere.",
            "Logic in a test folder, which is not measured however much it holds: the soak harness apps/vscode-plugin/test/soak/ is laid out like a workspace, 65 TypeScript files in its own role folders at 53e2b813, and no row shows one of them.",
            "A file's trend before a rename of an earlier PR: the trend is read from the stored snapshots by path, and a rename is followed only between the merge base and the head, so the trend of a file that an earlier refactor moved starts at the move (the six packages/dmn-modeler/src rows of PR 2950 start at the role-folder move b37502e7a, PR 2942) and cannot show that it grew in each of the last PRs.",
        ],
        reportsWrongly: [
            "Size is a weak sign that a file holds rules: a long table of values beside one function, or built by a call, is large and holds none.",
            "Message classes that only hold their fields (libs/shared/src/lib/modeler.ts, 919 code lines at 2e447ab7) are large and hold no rules.",
            "Complexity counts branches, not their depth: a flat dispatch over many cases scores as high as nested conditions.",
            "Formatting counts as code: an import or export list, or an array, that grows or that the formatter wraps once an edit takes it past the print width adds one code line per element, so a file can be listed as grown without a new rule (mergeOutcomes.ts in PR 2689, addOnsHandlers.ts and modelerCommandHandlers.ts in PR 2770, importGraph.ts's suffix array +6 in PR 2765).",
            "A file moved with edits beyond git's rename similarity shows as new and its old path as resolved (inMemoryViewUris.ts in PR 2608, 33 % similar to elementXmlUris.ts), and code moved into an existing file shows its source as resolved and its destination as grown (buildNoteElements.ts into mergeBuildNoteReaders.ts in PR 2693); a move the squash, one diff against the merge base, still records as a rename keeps its row and trend.",
            'A module that starts to run code shows as new although the file existed: at the merge base it ran no code and was not measured (libs/modeler-types/src/engine/domain/emptyDmn.ts in PR 2949, a constant whose template began to call getLatestVersion("c7"); its rename kept no row, because there was none at the base).',
        ],
        evidence: SIZE_AND_COMPLEXITY_EVIDENCE,
        groups: SIZE_AND_COMPLEXITY_GROUPS,
        values: SIZE_AND_COMPLEXITY_VALUES,
        changesView: "grown-values",
        findFindings: ({ repoRoot }) => sizeAndComplexityFindings(sources.read(repoRoot)),
    });
}
