import type { DocumentSyncOutcome } from "../../../../libs/modeler-core/src/editorSession/domain/documentWrite";
import { writeBaseRevision } from "../../../../libs/modeler-core/src/editorSession/domain/documentWrite";
import { CrossingEditMerge } from "../../../../libs/modeler-core/src/editorSession/service/CrossingEditMerge";
import type { EditorSessionDocuments } from "../../../../libs/modeler-core/src/editorSession/service/EditorSessionDocuments";
import type { EditorSessionStore } from "../../../../libs/modeler-core/src/editorSession/service/EditorSessionStore";
import { BpmnCrossingEditRules } from "../../../../libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules";
import { ModdleBpmnTextParser } from "../../../../libs/modeler-core/src/modeler/bpmn/adapter/out/moddle/ModdleBpmnTextParser";
import type { CrossingEditMergeOptions } from "@miragon/bpmn-modeler-shared";

import type { HostDocument } from "./hostDocument";

const EDITOR_ID = "emulated";

/** The core's merge of one page sync made against a replaced revision. */
export type CoreCrossingEditMerge = (
    ours: string,
    documentRevision: number | undefined,
    baseContent: string | undefined,
) => Promise<DocumentSyncOutcome>;

/**
 * Spike #3037: the core's own `CrossingEditMerge` with its BPMN gate
 * (`BpmnCrossingEditRules` on bpmn-moddle), its three attempts and the base
 * `PageSyncBase` answers, run over the emulated document instead of a VS Code one.
 * Only the store and the document are stand-ins; the merge, the gate and the
 * write sequence are the product's.
 */
export function coreCrossingEditMergeOf(
    document: HostDocument,
    options: CrossingEditMergeOptions = {},
): CoreCrossingEditMerge {
    const session = {};
    const store = {
        captureEditorSession: () => session,
        isCurrentEditorSession: () => true,
        currentHostDocumentRevision: () => document.revision,
        isHostDocumentRevisionCurrent: (_editorId: string, revision?: number) =>
            writeBaseRevision(revision) === document.revision,
        markHostDocumentUpdated: () => document.advanceRevision(),
    };
    const documents = { getContent: () => document.text };
    const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser(), options);
    return async (ours, documentRevision, baseContent) => {
        const revision = writeBaseRevision(documentRevision);
        const base = document.baseOf(revision, baseContent);
        const merge = new CrossingEditMerge(
            store as unknown as EditorSessionStore,
            documents as unknown as EditorSessionDocuments,
            rules,
            async (_editorId, content, atRevision) =>
                document.writeMergedAt(content, atRevision, {
                    base: base ?? "",
                    ours,
                    theirs: document.text,
                }),
        );
        try {
            return await merge.merge(EDITOR_ID, ours, base);
        } finally {
            // EditorDocumentSync.sync records every processed page edit; none here is `refused` or `failed`.
            document.recordPageWrite(revision, ours, baseContent);
        }
    };
}
