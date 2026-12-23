import {
    CancellationToken,
    CustomTextEditorProvider,
    ExtensionContext,
    TextDocument,
    WebviewPanel,
    window,
} from "vscode";

import {
    EditorHandle,
    EditorSessionLifecycle,
    EditorSessionParticipant,
    EditorSessionStore,
    NotifierPort,
    ReplacedEditorFlush,
    uriDisplayName,
    WebviewMessageRouter,
} from "@miragon/bpmn-modeler-core";

export type EditorHandleFactory = (
    viewType: string,
    editorId: string,
    webviewPanel: WebviewPanel,
    document: TextDocument,
    initialPanelVisible?: boolean,
) => EditorHandle;

/**
 * Per-`viewType` configuration for {@link ModelerEditorController}. Everything
 * that differs between the modeler editors is data here, so one controller
 * class serves all of them.
 */
export interface ModelerEditorOptions {
    viewType: string;
    messageRouter: WebviewMessageRouter;
    participants: readonly EditorSessionParticipant[];

    /**
     * Optional diff routing. Returning `true` means this resolve was handled
     * elsewhere (a diff pane), so the editor session must not be created.
     */
    delegateResolve?: (document: TextDocument, panel: WebviewPanel) => boolean;

    /** Persisted properties-panel visibility, pre-applied where supported. */
    initialPanelVisible?: () => boolean;

    /**
     * Keeps the page alive while its tab is hidden, so state that lives only in
     * the page (the BPMN editor's undo history) lasts a tab switch. Applies to
     * every pane of the view type, the diff panes included. Absent: VS Code
     * tears the page down and it asks for its document again when shown.
     */
    retainContextWhenHidden?: boolean;
}

/**
 * Generic `CustomTextEditorProvider` for the modeler editors.
 *
 * Constant-size as features grow: `resolveCustomTextEditor` reduces to URI
 * routing → create the handle → hand the session to the host-agnostic
 * {@link EditorSessionLifecycle}, which dispatches messages and runs every
 * {@link EditorSessionParticipant} — the same lifecycle the IntelliJ bridge runs.
 */
export class ModelerEditorController implements CustomTextEditorProvider {
    private readonly lifecycle: EditorSessionLifecycle;

    constructor(
        private readonly editorStore: EditorSessionStore,
        private readonly notifier: NotifierPort,
        private readonly replacedEditors: Pick<ReplacedEditorFlush, "flushBeforeReplacing">,
        private readonly createEditorHandle: EditorHandleFactory,
        private readonly options: ModelerEditorOptions,
    ) {
        this.lifecycle = new EditorSessionLifecycle(
            editorStore,
            notifier,
            options.messageRouter,
            options.participants,
        );
    }

    /**
     * Registers this provider as the custom editor for its `viewType` and adds
     * the resulting disposable to the extension context.
     */
    register(context: ExtensionContext): void {
        const provider = window.registerCustomEditorProvider(this.options.viewType, this, {
            webviewOptions: {
                retainContextWhenHidden: this.options.retainContextWhenHidden ?? false,
            },
        });
        context.subscriptions.push(provider);
    }

    /**
     * Called by VS Code whenever a matching file is opened. The diff branch
     * short-circuits before any session is created.
     */
    async resolveCustomTextEditor(
        document: TextDocument,
        webviewPanel: WebviewPanel,
        _token: CancellationToken,
    ): Promise<void> {
        try {
            // Diff branch: the diff controller owns this pane, so no
            // editor session is created. One provider per viewType makes the
            // entry point the only place that can decide diff-pane vs. editor.
            if (this.options.delegateResolve?.(document, webviewPanel)) {
                return;
            }

            const editorId = document.uri.toString();
            // Before the new page loads: its first messages need the listeners `open` wires.
            await this.replacedEditors.flushBeforeReplacing(editorId);
            const editorHandle = this.createEditorHandle(
                this.options.viewType,
                editorId,
                webviewPanel,
                document,
                this.options.initialPanelVisible?.(),
            );
            this.editorStore.register(editorHandle);
            // Reproduction breadcrumb: the open/close pair frames a session in the
            // channel so a bug report reads as a sequence of user steps.
            this.notifier.logInfo(
                `Editor opened: ${uriDisplayName(editorId)} (${this.options.viewType})`,
            );

            // Participant order still matters for behaviour: the render
            // participant must run first so the diagram is mounted before later
            // participants broadcast settings/engine state against it.
            await this.lifecycle.open(editorId, () =>
                this.notifier.logInfo(
                    `Editor closed: ${uriDisplayName(editorId)} (${this.options.viewType})`,
                ),
            );
        } catch (error) {
            this.notifier.showError((error as Error).message);
            this.notifier.logError(error as Error);
        }
    }
}
