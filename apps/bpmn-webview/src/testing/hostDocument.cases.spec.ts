import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { bpmnElementIdsChangedBetween } from "@miragon/bpmn-modeler-shared";
import { describe, expect, it } from "vitest";

import { HostDocument } from "./hostDocument";

type Side = "base" | "theirs" | "ours" | "merged";

interface CrossingCase {
    readonly name: string;
    readonly platforms?: Partial<Record<Side, string>>;
    readonly planes?: Partial<Record<Side, readonly string[]>>;
    readonly base: readonly string[];
    readonly theirs: readonly string[];
    readonly ours: readonly string[];
    readonly expected:
        | "alreadyMerged"
        | { readonly merged: readonly string[] }
        | {
              readonly merged: readonly string[];
              readonly without: string;
              readonly dropped: readonly string[];
          }
        | { readonly refused: string };
}

// The core's merge answers the same rows: BpmnCrossingEditRules.cases.spec.ts in libs/modeler-core.
const TABLE = JSON.parse(
    readFileSync(
        resolve(
            __dirname,
            "../../../../libs/modeler-core/src/modeler/bpmn/domain/crossingBpmnEdit.cases.json",
        ),
        "utf8",
    ),
) as {
    readonly platform: string;
    readonly document: readonly string[];
    readonly cases: readonly CrossingCase[];
};

const indented = (lines: readonly string[], indent: string): string[] =>
    lines.map((entry) => `${indent}${entry}`);

const documentOf = (row: CrossingCase, side: Side, process: readonly string[]): string =>
    TABLE.document
        .flatMap((line) => {
            if (line === "PROCESS") return indented(process, "    ");
            if (line === "PLANE") return indented(row.planes?.[side] ?? [], "      ");
            return [line];
        })
        .join("\n")
        .replace("PLATFORM", row.platforms?.[side] ?? TABLE.platform);

describe("the emulated host's merge of a BPMN edit that crossed a document change", () => {
    it.each(TABLE.cases)("$name", (row) => {
        const { base, theirs, ours, expected } = row;
        const document = new HostDocument(documentOf(row, "base", base));
        document.applyOutsideChange(documentOf(row, "theirs", theirs));

        const written = document.receiveWebviewWrite(documentOf(row, "ours", ours), 0, {
            via: "sync",
            baseContent: documentOf(row, "base", base),
        });

        if (expected === "alreadyMerged") {
            expect(written).toEqual({ outcome: "alreadyMerged" });
            expect(document.text).toBe(documentOf(row, "theirs", theirs));
        } else if ("without" in expected) {
            expect(written).toMatchObject({
                outcome: "merged",
                part: { reason: expected.without },
            });
            const { base: editBase, content } = written.part!;
            expect(bpmnElementIdsChangedBetween(editBase, content)).toEqual(expected.dropped);
            expect(document.text).toBe(documentOf(row, "merged", expected.merged));
        } else if ("merged" in expected) {
            expect(written).toEqual({ outcome: "merged" });
            expect(document.text).toBe(documentOf(row, "merged", expected.merged));
        } else {
            expect(written).toMatchObject({ outcome: "dropped", reason: expected.refused });
            expect(document.text).toBe(documentOf(row, "theirs", theirs));
        }
    });
});
