import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { EditorDocumentSync } from "../../../../../editorSession/service/EditorDocumentSync";
import { createTestHost } from "../../../../../testing";
import { ModdleBpmnTextParser } from "../moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "./BpmnCrossingEditRules";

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

function expectOutcome(row: CrossingCase, outcome: unknown, content: string): void {
    const { theirs, expected } = row;
    if (expected === "alreadyMerged") {
        expect(outcome).toBe("alreadyMerged");
        expect(content).toBe(documentOf(row, "theirs", theirs));
    } else if ("merged" in expected) {
        expect(outcome).toBe("merged");
        expect(content).toBe(documentOf(row, "merged", expected.merged));
    } else {
        expect(outcome).toMatchObject({ refusedMerge: expected.refused });
        expect(content).toBe(documentOf(row, "theirs", theirs));
    }
}

function openBase(row: CrossingCase, rules: BpmnCrossingEditRules) {
    const host = createTestHost();
    const sync = new EditorDocumentSync(host.store, host.documents, rules);
    const editor = host.openEditor("/work/order.bpmn", documentOf(row, "base", row.base));
    sync.register(editor.id);
    sync.read(editor.id, false);
    return { sync, editor };
}

// The host writes nothing for an edit that equals the base or the document, so it has nothing to refuse.
const writtenEdits = TABLE.cases.filter(
    (row) =>
        documentOf(row, "ours", row.ours) !== documentOf(row, "base", row.base) &&
        documentOf(row, "ours", row.ours) !== documentOf(row, "theirs", row.theirs),
);

describe("the core's merge of a BPMN edit that crossed a document change", () => {
    const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser());

    it.each(TABLE.cases)("$name", async (row) => {
        const { sync, editor } = openBase(row, rules);
        editor.content = documentOf(row, "theirs", row.theirs);
        sync.read(editor.id, true);

        const outcome = await sync.sync(editor.id, documentOf(row, "ours", row.ours), 0, documentOf(row, "base", row.base));

        expectOutcome(row, outcome, editor.content);
    });

    it.each(writtenEdits)("$name, when the change lands while the edit is written", async (row) => {
        const { sync, editor } = openBase(row, rules);
        editor.onDidChangeDocument(() => sync.read(editor.id, true));
        const ours = documentOf(row, "ours", row.ours);
        // The peer writes once; a merged text can equal the edit and must not provoke it again.
        let peerWrote = false;
        editor.changeDuringWrite = (content) => {
            if (peerWrote || content !== ours) return undefined;
            peerWrote = true;
            return documentOf(row, "theirs", row.theirs);
        };

        const outcome = await sync.sync(editor.id, ours, 0, documentOf(row, "base", row.base));

        expectOutcome(row, outcome, editor.content);
    });

    it("leaves out of the write race only the edits the host never writes", () => {
        expect(TABLE.cases.length - writtenEdits.length).toBe(2);
    });
});

// Spike #3037 E3c: each row through the merge and gate with derived routes; logs, asserts nothing. E3C_CASES=1.
describe.skipIf(process.env.E3C_CASES !== "1")("the case table with derived routes", () => {
    const derived = new BpmnCrossingEditRules(new ModdleBpmnTextParser(), { deriveRoutes: true });

    it.each(TABLE.cases)("$name", async (row) => {
        const { sync, editor } = openBase(row, derived);
        editor.content = documentOf(row, "theirs", row.theirs);
        sync.read(editor.id, true);
        const outcome = await sync.sync(
            editor.id,
            documentOf(row, "ours", row.ours),
            0,
            documentOf(row, "base", row.base),
        );
        const { expected } = row;
        const expectedClass =
            expected === "alreadyMerged" ? expected : "merged" in expected ? "merged" : expected.refused;
        const outcomeClass = typeof outcome === "string" ? outcome : outcome.refusedMerge;
        const sameText =
            expected !== "alreadyMerged" && "merged" in expected
                ? editor.content === documentOf(row, "merged", expected.merged)
                : undefined;
        console.log(
            `E3C_CASE ${JSON.stringify({
                row: TABLE.cases.indexOf(row) + 1,
                name: row.name,
                expectedClass,
                outcomeClass,
                sameText,
                waypoints: sameText === false ? editor.content.match(/<di:waypoint[^>]*>/g) : undefined,
            })}`,
        );
    });
});
