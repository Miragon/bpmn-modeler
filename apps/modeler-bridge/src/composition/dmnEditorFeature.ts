import { DmnEditorFeature } from "@miragon/bpmn-modeler-core";

import { BridgeSharedDeps } from "./sharedDeps";

/**
 * The DMN editor is the core {@link DmnEditorFeature} over the bridge's ports,
 * the same one VS Code builds. The host renders on `document/didChange` because
 * it owns the document revision, and it keeps no properties-panel visibility,
 * so every panel opens visible. DMN needs none of the BPMN editor's templates,
 * scripts, plugins or deployment status.
 */
export function register(deps: BridgeSharedDeps): DmnEditorFeature {
    return new DmnEditorFeature(
        {
            store: deps.store,
            documents: deps.documents,
            settings: deps.settings,
            notifier: deps.notifier,
        },
        {
            rendering: "host-driven",
            documentSync: {
                flushes: deps.flushSvc,
                pendingEdits: deps.pendingEdits,
                droppedEdits: deps.droppedEdits,
            },
        },
    );
}
