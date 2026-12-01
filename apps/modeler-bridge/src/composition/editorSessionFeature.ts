import {
    BpmnEditorFeature,
    DmnEditorFeature,
    EditorSessionLifecycle,
} from "@miragon/bpmn-modeler-core";

import { RpcEditorHandle } from "../editorSession/adapter/out/RpcEditorHandle";
import {
    EditorKindRuntime,
    editorSessionHandlers,
} from "../editorSession/adapter/in/editorSessionHandlers";
import { EditorKind } from "../protocol/domain/editorSessionProtocol";
import { bindHandlers } from "./bindHandlers";
import { BridgeSharedDeps } from "./sharedDeps";

/**
 * The editor-session feature is the bridge's lifecycle hub: the per-editor
 * handle registry, document sync, and the register/dispose RPC. It runs each
 * editor's router and participants, the BPMN editor's and the DMN editor's,
 * through the same {@link EditorSessionLifecycle} as VS Code, one lifecycle per
 * kind, so this module drives the lifecycles without knowing any of them.
 */
export function register(
    deps: BridgeSharedDeps,
    editors: {
        bpmn: Pick<BpmnEditorFeature, "bpmnService" | "router" | "participants">;
        dmn: Pick<DmnEditorFeature, "dmnService" | "router" | "participants">;
    },
    { pluginCacheRoot }: { pluginCacheRoot: string },
): void {
    const runtime = (
        { router, participants }: Pick<BpmnEditorFeature, "router" | "participants">,
        renderer: EditorKindRuntime["renderer"],
    ): EditorKindRuntime => ({
        lifecycle: new EditorSessionLifecycle(deps.store, deps.notifier, router, participants),
        renderer,
    });
    const kinds: Record<EditorKind, EditorKindRuntime> = {
        bpmn: runtime(editors.bpmn, editors.bpmn.bpmnService),
        dmn: runtime(editors.dmn, editors.dmn.dmnService),
    };

    bindHandlers(
        deps.rpc,
        editorSessionHandlers({
            store: deps.store,
            editors: kinds,
            mirror: deps.mirror,
            settingsMirror: deps.settings,
            pluginApprovals: deps.pluginApprovals,
            templatePreferences: deps.templatePreferences,
            workspaceTrust: deps.workspaceTrust,
            workspaceRoots: deps.nodeWorkspace,
            createEditorHandle: (session) =>
                new RpcEditorHandle(session, deps.mirror, deps.rpc, deps.settings, pluginCacheRoot),
            log: deps.log,
        }),
    );
}
