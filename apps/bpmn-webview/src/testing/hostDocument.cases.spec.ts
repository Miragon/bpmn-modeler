import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { HostDocument } from "./hostDocument";

interface CrossingCase {
    readonly name: string;
    readonly base: readonly string[];
    readonly theirs: readonly string[];
    readonly ours: readonly string[];
    readonly expected:
        "alreadyMerged" | { readonly merged: readonly string[] } | { readonly refused: string };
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
) as { readonly document: readonly string[]; readonly cases: readonly CrossingCase[] };

const documentOf = (process: readonly string[]): string =>
    TABLE.document
        .flatMap((line) => (line === "PROCESS" ? process.map((entry) => `    ${entry}`) : [line]))
        .join("\n");

describe("the emulated host's merge of a BPMN edit that crossed a document change", () => {
    it.each(TABLE.cases)("$name", ({ base, theirs, ours, expected }) => {
        const document = new HostDocument(documentOf(base));
        document.applyOutsideChange(documentOf(theirs));

        const written = document.receiveWebviewWrite(documentOf(ours), 0);

        if (expected === "alreadyMerged") {
            expect(written).toEqual({ outcome: "alreadyMerged" });
            expect(document.text).toBe(documentOf(theirs));
        } else if ("merged" in expected) {
            expect(written).toEqual({ outcome: "merged" });
            expect(document.text).toBe(documentOf(expected.merged));
        } else {
            expect(written).toMatchObject({ outcome: "dropped", reason: expected.refused });
            expect(document.text).toBe(documentOf(theirs));
        }
    });
});
