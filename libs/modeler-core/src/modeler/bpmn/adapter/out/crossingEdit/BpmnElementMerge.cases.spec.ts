import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { mergeCrossingEdit } from "@miragon/bpmn-modeler-shared";
import { describe, expect, it } from "vitest";

import { ModdleBpmnTextParser } from "../moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "./BpmnCrossingEditRules";
import { type ElementMergeOutcome, mergeCrossingEditByElement } from "./BpmnElementMerge";

type Side = "base" | "theirs" | "ours" | "merged";

interface CrossingRow {
    readonly name: string;
    readonly kind?: string;
    readonly platforms?: Partial<Record<Side, string>>;
    readonly planes?: Partial<Record<Side, readonly string[]>>;
    readonly base: readonly string[];
    readonly theirs: readonly string[];
    readonly ours: readonly string[];
    readonly expected: unknown;
    readonly elementMerge?: ElementMergeExpectation;
}

/** What Way 1 answers where the line merge refuses: the merged lines (process, plane) or the peer's whole text. */
type ElementMergeExpectation =
    | {
          readonly merged: readonly string[];
          readonly mergedPlane?: readonly string[];
          readonly peerWon: readonly string[];
          /**
           * Lines of the peer's text outside the process and the plane that the build writes otherwise: the
           * table's document declares dc and di without using them and leaves the plane empty.
           */
          readonly frameLinesLost?: number;
      }
    | { readonly peerWins: NonNullable<ElementMergeOutcome["fallback"]> };

const readTable = (file: string) =>
    JSON.parse(readFileSync(resolve(__dirname, "../../../domain", file), "utf8")) as {
        readonly platform: string;
        readonly document: readonly string[];
        readonly cases: readonly CrossingRow[];
        readonly lineRows?: Readonly<Record<string, ElementMergeExpectation>>;
    };

const LINE_TABLE = readTable("crossingBpmnEdit.cases.json");
const ELEMENT_TABLE = readTable("crossingBpmnElementMerge.cases.json");

const indented = (lines: readonly string[], indent: string): string[] =>
    lines.map((entry) => `${indent}${entry}`);

const documentOf = (
    row: CrossingRow,
    side: Side,
    process: readonly string[],
    plane: readonly string[] = row.planes?.[side] ?? [],
): string =>
    LINE_TABLE.document
        .flatMap((line) => {
            if (line === "PROCESS") return indented(process, "    ");
            if (line === "PLANE") return indented(plane, "      ");
            return [line];
        })
        .join("\n")
        .replace("PLATFORM", row.platforms?.[side] ?? LINE_TABLE.platform);

const sidesOf = (row: CrossingRow) => ({
    base: documentOf(row, "base", row.base),
    theirs: documentOf(row, "theirs", row.theirs),
    ours: documentOf(row, "ours", row.ours),
});

const PROCESS_BLOCK = /<bpmn:process [^>]*>\n([\s\S]*?)\n\s*<\/bpmn:process>/;
const PLANE_BLOCK = /<bpmndi:BPMNPlane [^>]*>\n([\s\S]*?)\n\s*<\/bpmndi:BPMNPlane>/;

const blockOf = (text: string, block: RegExp): string => block.exec(text)?.[1] ?? "";

function frameLinesLost(theirs: string, merged: string): string[] {
    const frame = (text: string) =>
        text.replace(PROCESS_BLOCK, "").replace(PLANE_BLOCK, "").split("\n");
    const kept = new Set(frame(merged));
    return frame(theirs).filter((line) => !kept.has(line)).map((line) => line.trim());
}

const DUMP = process.env.ELEMENT_MERGE_DUMP === "1";
const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser());

async function expectElementMerge(row: CrossingRow, outcome: ElementMergeOutcome) {
    const sides = sidesOf(row);
    if (DUMP) {
        console.log(`ELEMENT_MERGE_DUMP ${row.name}\n${JSON.stringify(outcome, null, 1)}`);
        if (outcome.kind === "merged") console.log(outcome.text);
    }
    const expected = row.elementMerge;
    expect(expected, "the row names Way 1's answer").toBeDefined();
    if (!expected) return;
    if ("peerWins" in expected) {
        expect(outcome).toEqual({ kind: "sameLines", fallback: expected.peerWins });
        return;
    }
    expect(outcome.kind).toBe("merged");
    if (outcome.kind !== "merged") return;
    const wanted = documentOf(row, "merged", expected.merged, expected.mergedPlane ?? row.planes?.theirs);
    expect(blockOf(outcome.text, PROCESS_BLOCK)).toBe(blockOf(wanted, PROCESS_BLOCK));
    expect(blockOf(outcome.text, PLANE_BLOCK)).toBe(blockOf(wanted, PLANE_BLOCK));
    expect(frameLinesLost(sides.theirs, outcome.text)).toHaveLength(expected.frameLinesLost ?? 0);
    expect(outcome.peerWon).toEqual(expected.peerWon);
    expect(await rules.admitMerged(outcome.text, sides)).toBe("admitted");
}

describe("Way 1: the element merge where the line merge refuses", () => {
    const sameLinesToday = LINE_TABLE.cases.filter(
        (row) => mergeCrossingEdit(sidesOf(row)).kind === "sameLines",
    );
    const mergedByLineToday = LINE_TABLE.cases.filter(
        (row) => mergeCrossingEdit(sidesOf(row)).kind !== "sameLines",
    );

    it("finds the line table's rows the line merge refuses", () => {
        expect(sameLinesToday.map((row) => row.name)).toHaveLength(3);
    });

    it.each(mergedByLineToday)("leaves the line merge's answer as it is: $name", async (row) => {
        expect(await mergeCrossingEditByElement(sidesOf(row))).toEqual(
            mergeCrossingEdit(sidesOf(row)),
        );
    });

    it.each(sameLinesToday)("line table: $name", async (row) => {
        const withExpectation = {
            ...row,
            elementMerge: ELEMENT_TABLE.lineRows?.[row.name],
        };
        await expectElementMerge(withExpectation, await mergeCrossingEditByElement(sidesOf(row)));
    });

    it.each(ELEMENT_TABLE.cases)("$kind: $name", async (row) => {
        expect(mergeCrossingEdit(sidesOf(row)).kind, "the line merge refuses the row").toBe(
            "sameLines",
        );
        await expectElementMerge(row, await mergeCrossingEditByElement(sidesOf(row)));
    });
});
