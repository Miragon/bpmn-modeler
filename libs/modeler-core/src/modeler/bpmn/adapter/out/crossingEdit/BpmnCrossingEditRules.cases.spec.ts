import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import type { PartialMerge } from "../../../../../editorSession/domain/documentWrite";
import { EditorDocumentSync } from "../../../../../editorSession/service/EditorDocumentSync";
import { createTestHost } from "../../../../../testing";
import { ModdleBpmnTextParser } from "../moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "./BpmnCrossingEditRules";
import { BpmnJsFlowRouteLayout } from "./upstreamInternals/BpmnJsFlowRouteLayout";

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
    } else if ("without" in expected) {
        expect(outcome).toEqual({
            partRefused: expected.without,
            editedElements: expect.any(Array),
        });
        const { editedElements } = outcome as PartialMerge;
        expect(editedElements.map(({ elementId }) => elementId)).toEqual(expected.dropped);
        expect(content).toBe(documentOf(row, "merged", expected.merged));
    } else if ("merged" in expected) {
        expect(outcome).toBe("merged");
        expect(content).toBe(documentOf(row, "merged", expected.merged));
    } else {
        expect(outcome).toMatchObject({ refusedMerge: expected.refused });
        expect(content).toBe(documentOf(row, "theirs", theirs));
    }
}

function openBase(row: CrossingCase) {
    const host = createTestHost();
    const sync = new EditorDocumentSync(host.store, host.documents, {
        rules: new BpmnCrossingEditRules(new ModdleBpmnTextParser()),
        routes: new BpmnJsFlowRouteLayout(),
        logger: host.notifier,
    });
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

// Composed as BpmnEditorFeature composes it where the core counts the revisions.
describe("the core's merge of a BPMN edit that crossed a document change", () => {
    it.each(TABLE.cases)("$name", async (row) => {
        const { sync, editor } = openBase(row);
        editor.content = documentOf(row, "theirs", row.theirs);
        sync.read(editor.id, true);

        const outcome = await sync.sync(
            editor.id,
            documentOf(row, "ours", row.ours),
            0,
            documentOf(row, "base", row.base),
        );

        expectOutcome(row, outcome, editor.content);
    });

    it.each(writtenEdits)("$name, when the change lands while the edit is written", async (row) => {
        const { sync, editor } = openBase(row);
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
