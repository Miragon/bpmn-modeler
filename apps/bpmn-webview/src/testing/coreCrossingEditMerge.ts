import type { DocumentSyncOutcome } from "../../../../libs/modeler-core/src/editorSession/domain/documentWrite";
import { writeBaseRevision } from "../../../../libs/modeler-core/src/editorSession/domain/documentWrite";
import { CrossingEditMerge } from "../../../../libs/modeler-core/src/editorSession/service/CrossingEditMerge";
import type { EditorSessionDocuments } from "../../../../libs/modeler-core/src/editorSession/service/EditorSessionDocuments";
import type { EditorSessionStore } from "../../../../libs/modeler-core/src/editorSession/service/EditorSessionStore";
import { BpmnCrossingEditRules } from "../../../../libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules";
import { ModdleBpmnTextParser } from "../../../../libs/modeler-core/src/modeler/bpmn/adapter/out/moddle/ModdleBpmnTextParser";
import type { HostDocument } from "./hostDocument";

const EDITOR_ID = "emulated";

/** The core's merge of one page sync made against a replaced revision. */
export type CoreCrossingEditMerge = (
    ours: string,
    documentRevision: number | undefined,
) => Promise<DocumentSyncOutcome>;

/**
 * Spike #3037: the core's own `CrossingEditMerge` with its BPMN gate
 * (`BpmnCrossingEditRules` on bpmn-moddle), its three attempts and its
 * revision texts, run over the emulated document instead of a VS Code one.
 * Only the store and the document are stand-ins; the merge, the gate and the
 * write sequence are the product's.
 */
export function coreCrossingEditMergeOf(document: HostDocument): CoreCrossingEditMerge {
    const session = {};
    const store = {
        captureEditorSession: () => session,
        isCurrentEditorSession: () => true,
        textAtRevision: (_editorId: string, _session: object, revision: number) =>
            document.textAt(revision),
        recordRevisionText: (_editorId: string, _session: object, revision: number, text: string) =>
            document.recordRevisionText(revision, text),
        currentHostDocumentRevision: () => document.revision,
        isHostDocumentRevisionCurrent: (_editorId: string, revision?: number) =>
            writeBaseRevision(revision) === document.revision,
        markHostDocumentUpdated: () => document.advanceRevision(),
    };
    const documents = { getContent: () => document.text };
    const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser());
    return (ours, documentRevision) => {
        const base = document.textAt(writeBaseRevision(documentRevision)) ?? "";
        const merge = new CrossingEditMerge(
            store as unknown as EditorSessionStore,
            documents as unknown as EditorSessionDocuments,
            rules,
            async (_editorId, content, revision) =>
                document.writeMergedAt(content, revision, { base, ours, theirs: document.text }),
        );
        return merge.merge(EDITOR_ID, ours, documentRevision);
    };
}
