import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { elementsMisplacedByMerge, type LineAlignment, mergeCrossingEdit } from "@miragon/bpmn-modeler-shared";
import { describe, expect, it } from "vitest";

import { EditorDocumentSync } from "../../../../../editorSession/service/EditorDocumentSync";
import { createTestHost } from "../../../../../testing";
import { ModdleBpmnTextParser } from "../moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "./BpmnCrossingEditRules";

/**
 * Spike #3037 E1: each row of the gate's case table under each alignment of
 * the merge and the gate, as one `E1_CASE {json}` line per row and variant.
 * Skipped unless E1_CASES=1. From the repository root:
 *
 *   E1_CASES=1 corepack yarn vitest run --project modeler-core --silent=false \
 *     libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules.e1.spec.ts
 */

type Side = "base" | "theirs" | "ours" | "merged";

interface CrossingCase {
    readonly name: string;
    readonly platforms?: Partial<Record<Side, string>>;
    readonly planes?: Partial<Record<Side, readonly string[]>>;
    readonly base: readonly string[];
    readonly theirs: readonly string[];
    readonly ours: readonly string[];
    readonly expected:
        "alreadyMerged" | { readonly merged: readonly string[] } | { readonly refused: string };
}

const TABLE = JSON.parse(
    readFileSync(resolve(__dirname, "../../../domain/crossingBpmnEdit.cases.json"), "utf8"),
) as {
    readonly platform: string;
    readonly document: readonly string[];
    readonly cases: readonly CrossingCase[];
};

const documentOf = (row: CrossingCase, side: Side, process: readonly string[]): string =>
    TABLE.document
        .flatMap((line) => {
            if (line === "PROCESS") return process.map((entry) => `    ${entry}`);
            if (line === "PLANE") return (row.planes?.[side] ?? []).map((entry) => `      ${entry}`);
            return [line];
        })
        .join("\n")
        .replace("PLATFORM", row.platforms?.[side] ?? TABLE.platform);

const VARIANTS = {
    myers: { merge: "myers", gate: "myers" },
    anchoredMerge: { merge: "anchored", gate: "myers" },
    anchoredMergeAndGate: { merge: "anchored", gate: "anchored" },
} as const satisfies Record<string, { merge: LineAlignment; gate: LineAlignment }>;

function classOf(row: CrossingCase, outcome: unknown, content: string): string {
    if (outcome === "alreadyMerged") return "alreadyMerged";
    if (outcome === "merged") {
        if (!("merged" in (row.expected as object))) return "merged(unexpected)";
        const expected = documentOf(row, "merged", (row.expected as { merged: string[] }).merged);
        return content === expected ? "merged" : "merged(other text)";
    }
    const refused = (outcome as { refusedMerge?: string }).refusedMerge;
    return refused ? `refused:${refused}` : String(outcome);
}

const expectedClass = (row: CrossingCase): string =>
    row.expected === "alreadyMerged"
        ? "alreadyMerged"
        : "merged" in row.expected
          ? "merged"
          : `refused:${row.expected.refused}`;

describe.skipIf(process.env.E1_CASES !== "1")("spike #3037 E1: the case table per alignment", () => {
    it("logs each row's class under each variant", { timeout: 120_000 }, async () => {
        for (const [variant, alignment] of Object.entries(VARIANTS)) {
            const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser(), alignment);
            for (const [index, row] of TABLE.cases.entries()) {
                const base = documentOf(row, "base", row.base);
                const theirs = documentOf(row, "theirs", row.theirs);
                const ours = documentOf(row, "ours", row.ours);
                const host = createTestHost();
                const sync = new EditorDocumentSync(host.store, host.documents, rules);
                const editor = host.openEditor("/work/order.bpmn", base);
                sync.register(editor.id);
                sync.read(editor.id, false);
                editor.content = theirs;
                sync.read(editor.id, true);
                const outcome = await sync.sync(editor.id, ours, 0, base);
                const ungated = mergeCrossingEdit({ base, ours, theirs }, { alignment: alignment.merge });
                const sides = { base, ours, theirs };
                console.log(
                    `E1_CASE ${JSON.stringify({
                        variant,
                        row: index,
                        name: row.name,
                        expected: expectedClass(row),
                        got: classOf(row, outcome, editor.content),
                        editedElements: (outcome as { editedElements?: unknown }).editedElements,
                        ungated: ungated.kind,
                        ...(ungated.kind === "merged"
                            ? {
                                  misplacedMyersReading: elementsMisplacedByMerge(ungated.text, sides, "myers"),
                                  misplacedAnchoredReading: elementsMisplacedByMerge(
                                      ungated.text,
                                      sides,
                                      "anchored",
                                  ),
                                  ...(index >= 38 && index <= 40
                                      ? {
                                            process: ungated.text
                                                .split("\n")
                                                .filter((line) => /id="[ABC]"|channel|_di"|Bounds/.test(line))
                                                .map((line) => line.trim()),
                                        }
                                      : {}),
                              }
                            : {}),
                    })}`,
                );
            }
        }
        expect(TABLE.cases.length).toBe(42);
    });
});
