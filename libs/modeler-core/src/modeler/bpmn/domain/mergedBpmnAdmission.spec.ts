import type { CrossingEditVerdict } from "@miragon/bpmn-modeler-shared";
import { describe, expect, it } from "vitest";

import {
    BpmnTextParse,
    MergedBpmnParses,
    mergedBpmnVerdict,
    mergeKeepsEngine,
    parsedCleanly,
    verdictWithoutOurs,
} from "./mergedBpmnAdmission";

const C7 =
    '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:modeler="http://camunda.org/schema/modeler/1.0" modeler:executionPlatform="Camunda Platform" modeler:executionPlatformVersion="7.22.0">';
const C8 =
    '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:modeler="http://camunda.org/schema/modeler/1.0" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.8.0">';
const DESIGNER = '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL">';

const clean: BpmnTextParse = { kind: "parsed", warnings: [] };
const rejected: BpmnTextParse = { kind: "rejected" };
const warned = (...warnings: string[]): BpmnTextParse => ({ kind: "parsed", warnings });
const unparsable = (line: number) =>
    `unparsable content <bpmn:task> detected\n\tline: ${line}\n\tcolumn: 4\n\tnested error: duplicate ID <A>`;

describe("mergeKeepsEngine", () => {
    it.each<[string, string, string, boolean]>([
        ["keeps a Camunda 7 diagram", C7, C7.replace("7.22.0", "7.23.0"), true],
        ["keeps a diagram without an engine", DESIGNER, DESIGNER, true],
        ["refuses a merge that turns Camunda 7 into Camunda 8", C8, C7, false],
        ["refuses a merge that drops the engine", DESIGNER, C7, false],
    ])("%s", (_case, merged, theirs, keeps) => {
        expect(mergeKeepsEngine(merged, theirs)).toBe(keeps);
    });
});

describe("parsedCleanly", () => {
    it.each<[BpmnTextParse, boolean]>([
        [clean, true],
        [warned("unresolved reference <GONE>"), false],
        [rejected, false],
    ])("%j: %s", (parse, cleanly) => {
        expect(parsedCleanly(parse)).toBe(cleanly);
    });
});

const VERDICTS: readonly [string, MergedBpmnParses, CrossingEditVerdict][] = [
    [
        "admits a merged text whose warnings a side already had",
        {
            merged: warned("unresolved reference <GONE>"),
            theirs: warned("unresolved reference <GONE>"),
            ours: clean,
        },
        "admitted",
    ],
    [
        "admits a warning a side had, though lines above it moved",
        {
            merged: warned(unparsable(9)),
            theirs: warned(unparsable(4)),
            ours: warned(unparsable(5)),
        },
        "admitted",
    ],
    [
        "refuses a reference the merge left dangling",
        { merged: warned("unresolved reference <Task_T>"), theirs: clean, ours: clean },
        "invalidMerge",
    ],
    [
        "refuses a warning where the sides have only another one",
        {
            merged: warned("unresolved reference <Task_T>"),
            theirs: warned("unresolved reference <GONE>"),
            ours: warned("unresolved reference <GONE>"),
        },
        "invalidMerge",
    ],
    [
        "refuses a warning more often than either side has it",
        {
            merged: warned(unparsable(4), unparsable(9)),
            theirs: warned(unparsable(4)),
            ours: warned(unparsable(4)),
        },
        "invalidMerge",
    ],
    [
        "refuses a merged text the parser rejects",
        { merged: rejected, theirs: clean, ours: clean },
        "invalidMerge",
    ],
    [
        "says the document itself cannot be read when the parser rejects it",
        { merged: rejected, theirs: rejected, ours: clean },
        "unreadableDocument",
    ],
    [
        "admits a merged text with a page's own warning",
        {
            merged: warned("unresolved reference <X>"),
            theirs: clean,
            ours: warned("unresolved reference <X>"),
        },
        "admitted",
    ],
];

describe("mergedBpmnVerdict", () => {
    it.each(VERDICTS)("%s", (_case, parses, verdict) => {
        expect(mergedBpmnVerdict(parses)).toBe(verdict);
    });
});

describe("verdictWithoutOurs", () => {
    const warning = warned("unresolved reference <GONE>");

    it.each<[string, Omit<MergedBpmnParses, "ours">, CrossingEditVerdict | undefined]>([
        ["the document has every warning", { merged: warning, theirs: warning }, "admitted"],
        ["the document is rejected", { merged: warning, theirs: rejected }, "unreadableDocument"],
        ["the merged text is rejected", { merged: rejected, theirs: clean }, "invalidMerge"],
        ["the document lacks a warning", { merged: warning, theirs: clean }, undefined],
        [
            "the document has a warning less often",
            { merged: warned(unparsable(4), unparsable(9)), theirs: warned(unparsable(4)) },
            undefined,
        ],
    ])("%s", (_case, parses, verdict) => {
        expect(verdictWithoutOurs(parses)).toBe(verdict);
    });

    it.each(VERDICTS)("never differs from the full verdict: %s", (_case, parses, verdict) => {
        expect(verdictWithoutOurs(parses) ?? verdict).toBe(verdict);
    });
});
