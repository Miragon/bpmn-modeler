import { ExtensionContext } from "vscode";

import { PropertiesPanelStateRepository } from "../modeler/editor-session/adapter/out/PropertiesPanelStateRepository";
import {
    DmnEditorFeature,
    logSourceOf,
    RouteLookup,
    WebviewMessageRouter,
} from "@miragon/bpmn-modeler-core";
import { registerWebviewLogHandlers } from "@miragon/bpmn-modeler-core";
import { registerWebviewNotificationHandlers } from "@miragon/bpmn-modeler-core";
import { documentFlushedHandler } from "@miragon/bpmn-modeler-core";
import { displayDocumentHandler, DocumentRenderParticipant } from "@miragon/bpmn-modeler-core";
import { FormModelerService } from "@miragon/bpmn-modeler-core";
import { FormEngineStatusBarParticipant, JsonFormTextEdits } from "@miragon/bpmn-modeler-core";
import { ModelerEditorController } from "../modeler/editor-session/adapter/in/ModelerEditorController";
import { DocumentSaveFlushController } from "../modeler/editor-session/adapter/in/DocumentSaveFlushController";
import { FormValuesParticipant } from "../modeler/form/adapter/in/editor-participants/FormValuesParticipant";
import { syncDocumentHandler } from "@miragon/bpmn-modeler-core";
import {
    getFormInputValuesHandler,
    updateFormOutputValuesHandler,
} from "../modeler/form/adapter/in/webview-handlers/formMessageHandlers";
import { DMN_VIEW_TYPE, FORM_VIEW_TYPE } from "@miragon/bpmn-modeler-core";
import { DiffController } from "../diff/adapter/in/DiffController";
import * as formValuesFeature from "./formValuesFeature";
import { SharedDeps } from "./sharedDeps";

/**
 * The editor feature owns the DMN and Form custom-editor controllers, the
 * per-document services and message routers behind them, and the save flush
 * that every editor format shares. The BPMN editor is `bpmnEditorFeature`'s.
 */
export function register(
    context: ExtensionContext,
    deps: SharedDeps,
    handles: { dmnDiffController: DiffController },
): {
    dmnEditorRoutes: RouteLookup;
    formEditorRoutes: RouteLookup;
    formService: FormModelerService;
} {
    // DMN keeps its own default panel visibility under a distinct key.
    const dmnEditor = new DmnEditorFeature(
        {
            store: deps.editorStore,
            documents: deps.vsDocument,
            settings: deps.vsSettings,
            notifier: deps.notifier,
        },
        {
            rendering: "on-host-document-change",
            documentSync: {
                flushes: deps.flushSvc,
                pendingEdits: deps.pendingEdits,
                droppedEdits: deps.droppedEdits,
            },
            propertiesPanelState: new PropertiesPanelStateRepository(
                context,
                "dmnPropertiesPanelVisible",
            ),
        },
    );
    const formService = new FormModelerService(deps.editorStore, deps.vsDocument, deps.notifier, {
        picker: deps.picker,
        pendingEdits: deps.pendingEdits,
        textEdits: new JsonFormTextEdits(),
    });
    const formValues = formValuesFeature.register(context, deps);

    const resolveSource = logSourceOf(deps.vsDocument);

    const formMessageRouter = new WebviewMessageRouter()
        .on(
            "GetFormFileCommand",
            displayDocumentHandler(
                formService,
                deps.notifier,
                "Form editor is ready",
                deps.editorStore,
            ),
        )
        .on("GetFormInputValuesCommand", getFormInputValuesHandler(formValues))
        .on("UpdateFormOutputValuesCommand", updateFormOutputValuesHandler(formValues))
        .on("SyncDocumentCommand", syncDocumentHandler(formService, deps.droppedEdits))
        .on("DocumentFlushedCommand", documentFlushedHandler(deps.flushSvc));
    registerWebviewLogHandlers(formMessageRouter, deps.notifier, resolveSource);
    registerWebviewNotificationHandlers(formMessageRouter, deps.notifier);

    new ModelerEditorController(
        deps.editorStore,
        deps.notifier,
        deps.replacedEditors,
        deps.createEditorHandle,
        {
            viewType: DMN_VIEW_TYPE,
            messageRouter: dmnEditor.router,
            participants: [...dmnEditor.participants],
            delegateResolve: handles.dmnDiffController.resolveWhenDiffPane,
            initialPanelVisible: () => dmnEditor.initialPanelVisible(),
        },
    ).register(context);
    new ModelerEditorController(
        deps.editorStore,
        deps.notifier,
        deps.replacedEditors,
        deps.createEditorHandle,
        {
            viewType: FORM_VIEW_TYPE,
            messageRouter: formMessageRouter,
            participants: [
                new DocumentRenderParticipant(formService, ".form", deps.notifier),
                new FormEngineStatusBarParticipant(deps.statusBar, deps.vsDocument),
                new FormValuesParticipant(formValues),
            ],
        },
    ).register(context);

    deps.pendingEdits.serve(".form", formService);
    // Flush pending webview changes into the buffer before every save so a
    // persist never trails the live model.
    new DocumentSaveFlushController(deps.editorStore, deps.pendingEdits, deps.notifier).register(
        context,
    );

    return {
        dmnEditorRoutes: dmnEditor.router,
        formEditorRoutes: formMessageRouter,
        formService,
    };
}
