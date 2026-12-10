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
        .flatMap((line) => (line === "PROCESS" ? process.map((entry) => `    ${entry}`) : [line]))
        .join("\n")
        .replace("PLATFORM", row.platforms?.[side] ?? TABLE.platform);

describe("the core's merge of a BPMN edit that crossed a document change", () => {
    const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser());

    it.each(TABLE.cases)("$name", async (row) => {
        const { base, theirs, ours, expected } = row;
        const host = createTestHost();
        const sync = new EditorDocumentSync(host.store, host.documents, rules);
        const editor = host.openEditor("/work/order.bpmn", documentOf(row, "base", base));
        sync.register(editor.id);
        sync.read(editor.id, false);
        editor.content = documentOf(row, "theirs", theirs);
        sync.read(editor.id, true);

        const outcome = await sync.sync(editor.id, documentOf(row, "ours", ours), 0);

        if (expected === "alreadyMerged") {
            expect(outcome).toBe("alreadyMerged");
            expect(editor.content).toBe(documentOf(row, "theirs", theirs));
        } else if ("merged" in expected) {
            expect(outcome).toBe("merged");
            expect(editor.content).toBe(documentOf(row, "merged", expected.merged));
        } else {
            expect(outcome).toMatchObject({ refusedMerge: expected.refused });
            expect(editor.content).toBe(documentOf(row, "theirs", theirs));
        }
    });
});
