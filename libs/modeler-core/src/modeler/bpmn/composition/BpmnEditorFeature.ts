import {
    BpmnEditorCommand,
    BpmnEditorCommandType,
    DocumentImportedCommand,
    EditorPointerMovedCommand,
    EditorSelectionChangedCommand,
    GetBpmnFileCommand,
    GetBpmnModelerSettingCommand,
    GetBpmnPluginsCommand,
    GetFormPreviewCommand,
    GetFormReferenceStatusCommand,
    LogErrorCommand,
    LogWarningCommand,
    MessageOfType,
    NavigateToImplementationCommand,
    NavigateToReferencedModelCommand,
    OpenScriptEditorCommand,
    OpenScriptEditorsCommand,
    SearchWorkspaceDefinitionsCommand,
    SyncActivitiesCommand,
    UpdateScriptSourceCommand,
    UpdateScriptVariablesCommand,
} from "@miragon/bpmn-modeler-shared";

import { TemplatePreferenceStorePort } from "../../../kernel/port/templatePreferencePorts";
import {
    ClipboardPort,
    NotifierPort,
    PickerPort,
    SettingsPort,
    StatusBarPort,
    WorkspacePort,
} from "../../../kernel/port/hostPorts";
import { EditorSessionDocuments } from "../../../editorSession/service/EditorSessionDocuments";
import { ArtifactService } from "../../../kernel/service/ArtifactService";
import { ClosedEditorHistories } from "../../../editorSession/domain/closedEditorHistories";
import { EditorSessionParticipant } from "../../../editorSession/domain/EditorSessionParticipant";
import {
    displayDocumentHandler,
    documentImportedHandler,
    failedExportHandler,
    pageEditLossHandler,
    syncDocumentHandler,
} from "../../../editorSession/adapter/in/documentMessageHandlers";
import { propertiesPanelRoutes } from "../../../editorSession/adapter/in/propertiesPanelMessageHandlers";
import { requestFocusHandler } from "../../../editorSession/adapter/in/webviewFocusMessageHandlers";
import { webviewLogHandler } from "../../../editorSession/adapter/in/webviewLogMessageHandlers";
import { logSourceOf } from "../../../editorSession/service/webviewLog";
import { showInfoHandler } from "../../../editorSession/adapter/in/webviewNotificationMessageHandlers";
import { documentFlushedHandler } from "../../../editorSession/service/DocumentFlushService";
import { CoreWrittenEdits } from "../../../editorSession/port/CurrentTextWriter";
import { EditorContribution } from "../../../editorSession/service/EditorContribution";
import { EditorSessionStore } from "../../../editorSession/service/EditorSessionStore";
import { ModelerDocumentSync } from "../../../editorSession/service/ModelerDocumentSync";
import { PropertiesPanelService } from "../../../editorSession/service/PropertiesPanelService";
import { PropertiesPanelStatePort } from "../../../editorSession/port/PropertiesPanelStatePort";
import {
    CommandTable,
    MessageHandler,
    WebviewMessageRouter,
} from "../../../editorSession/service/WebviewMessageRouter";
import { renderParticipantFor } from "../../../editorSession/service/DocumentRenderParticipant";
import {
    coreCountsRevisions,
    DocumentRendering,
} from "../../../editorSession/domain/documentRendering";
import { DiagnosticsPort, ElementIdReviewPort, LintingPreferencePort } from "../port/bpmnPorts";
import { NoopDiagnostics } from "../adapter/out/bpmnlint/NoopDiagnostics";
import { ModdleBpmnTextParser } from "../adapter/out/moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "../adapter/out/crossingEdit/BpmnCrossingEditRules";
import { BpmnJsFlowRouteLayout } from "../adapter/out/crossingEdit/upstreamInternals/BpmnJsFlowRouteLayout";
import {
    answerWithoutPluginsHandler,
    cleanupReportHandler,
    diagramFormattedHandler,
    elementIdProposalsHandler,
    elementIdsAppliedHandler,
    getBpmnlintConfigHandler,
    getBpmnModelerSettingHandler,
    getClipboardHandler,
    getElementTemplatesHandler,
    getTextClipboardHandler,
    openElementIdReviewHandler,
    resumeElementIdReviewHandler,
    setClipboardHandler,
    setLintingEnabledHandler,
    setTextClipboardHandler,
    updateLintResultsHandler,
} from "../adapter/in/bpmnMessageHandlers";
import { BpmnClipboardMediator } from "../service/BpmnClipboardMediator";
import {
    BpmnElementTemplatesService,
    CachedTemplateProvider,
} from "../service/BpmnElementTemplatesService";
import { BpmnLayoutService } from "../service/BpmnLayoutService";
import { BpmnLintConfigLocator } from "../service/BpmnLintConfigLocator";
import { BpmnLintConfigService } from "../service/BpmnLintConfigService";
import { BpmnModelerService } from "../service/BpmnModelerService";
import { BpmnSettingsBroadcaster } from "../service/BpmnSettingsBroadcaster";
import { BpmnlintParticipant } from "../service/BpmnlintParticipant";
import { BpmnSettingsParticipant } from "../service/BpmnSettingsParticipant";
import { ElementIdReviewParticipant } from "../service/ElementIdReviewParticipant";
import { ElementIdReviewService } from "../service/ElementIdReviewService";
import { ElementTemplatesParticipant } from "../service/ElementTemplatesParticipant";
import { EngineVersionStatusBarParticipant } from "../service/EngineVersionStatusBarParticipant";
import { LoadedTemplateDirs } from "../service/LoadedTemplateDirs";
import { RulePackageInventory } from "../service/RulePackageInventory";
import { TemplateInventory } from "../service/TemplateInventory";
import { BpmnRulePackagePorts, RulePackageLinting, rulePackageLinting } from "./rulePackageLinting";

export type { BpmnRulePackagePorts } from "./rulePackageLinting";

/** The document plumbing: a host routes all three to the core's document services, or none. */
export const DOCUMENT_SYNC_COMMAND_TYPES = [
    "GetBpmnFileCommand",
    "SyncDocumentCommand",
    "DocumentFlushedCommand",
] as const satisfies readonly BpmnEditorCommandType[];

export type DocumentSyncCommandType = (typeof DOCUMENT_SYNC_COMMAND_TYPES)[number];

type DocumentSyncCommand = MessageOfType<DocumentSyncCommandType>;

export interface BpmnEditorHostPorts {
    readonly store: EditorSessionStore;
    readonly documents: EditorSessionDocuments;
    readonly workspace: WorkspacePort;
    readonly settings: SettingsPort;
    readonly notifier: NotifierPort;
    readonly picker: PickerPort;
    readonly statusBar: StatusBarPort;
    readonly clipboard: ClipboardPort;
    readonly artifacts: ArtifactService;
    /** Absent on a host without a Problems panel. */
    readonly diagnostics?: DiagnosticsPort;
    /** Merges the marketplace cache into element-template discovery. */
    readonly templateProvider?: CachedTemplateProvider;
    /** Absent: the host keeps no template switches, and every template is offered. */
    readonly templatePreferences?: TemplatePreferenceStorePort;
    /** Absent: bpmnlint runs no workspace rule package, only the bundled rules. */
    readonly rulePackages?: BpmnRulePackagePorts;
    /** Absent: Generate IDs from Names only says this host cannot show the review. */
    readonly elementIdReview?: ElementIdReviewPort;
}

/** What differs between hosts; an absent capability ignores its commands with one reason. */
export interface BpmnEditorHostExtensions {
    readonly rendering: DocumentRendering;
    /** Absent: the host's own plumbing owns the document. */
    readonly documentSync?: ModelerDocumentSync;
    /** Absent: the host has no linting switch. */
    readonly lintingPreference?: LintingPreferencePort;
    /** Absent: every panel opens visible, and a toggle lasts as long as its webview. */
    readonly propertiesPanelState?: PropertiesPanelStatePort;
    /** `false`: the editor shows no View / Design / Implement switch. Absent: it offers one. */
    readonly modeSwitch?: boolean;
    /**
     * `true` where the page's undo history replaced one the host restored on
     * reopen: a reopened editor tells its page that the history ended with the
     * closed editor. Absent: it tells nothing.
     */
    readonly undoHintAfterReopen?: boolean;
}

/** The other features' handlers and participants, which the hosts' composition hands over. */
export interface BpmnEditorContributions {
    readonly navigation: EditorContribution<
        NavigateToReferencedModelCommand | GetFormReferenceStatusCommand | GetFormPreviewCommand
    >;
    readonly definitionSearch: EditorContribution<SearchWorkspaceDefinitionsCommand>;
    readonly deploymentStatus: EditorSessionParticipant;
    /**
     * Its `GetBpmnModelerSettingCommand` handler runs after the settings
     * broadcast and `pageBooted` before it; its `DocumentImportedCommand`
     * handler after the store counted the import; its `document` takes the
     * editor's writer where the core counts the revisions, and is drained
     * before every flush.
     */
    readonly scriptEditor: EditorContribution<
        | OpenScriptEditorCommand
        | OpenScriptEditorsCommand
        | UpdateScriptSourceCommand
        | UpdateScriptVariablesCommand
        | GetBpmnModelerSettingCommand
        | DocumentImportedCommand
    > & {
        readonly document: CoreWrittenEdits;
        readonly pageBooted: MessageHandler<GetBpmnModelerSettingCommand>;
    };
    readonly codeLink: EditorContribution<NavigateToImplementationCommand | SyncActivitiesCommand>;
    /** Absent: the host serves no plugins, and the editor is told so at once. */
    readonly plugins?: EditorContribution<GetBpmnPluginsCommand>;
    /**
     * Its `GetBpmnFileCommand` handler runs once the page got its document. Absent: the host knows
     * no peers, the canvas shows none, and nobody learns what the user selects or points at.
     */
    readonly presence?: EditorContribution<
        GetBpmnFileCommand | EditorSelectionChangedCommand | EditorPointerMovedCommand
    >;
}

/**
 * The BPMN editor for every host: builds its services from the host's ports,
 * one router from a table that names every BPMN editor command, and the
 * session participants in one order. Other features reach it only through
 * {@link BpmnEditorContributions}, which the hosts' composition hands over.
 */
export class BpmnEditorFeature {
    readonly bpmnService: BpmnModelerService;
    readonly templates: BpmnElementTemplatesService;
    /** What the add-on catalog lists of the element templates. */
    readonly templateInventory: TemplateInventory;
    readonly layout: BpmnLayoutService;
    readonly elementIdReview: ElementIdReviewService;
    readonly lintConfig: BpmnLintConfigService;
    /** What the add-on catalog lists of the rule packages; absent without {@link BpmnRulePackagePorts}. */
    readonly rulePackageInventory?: RulePackageInventory;
    readonly router: WebviewMessageRouter;
    readonly participants: readonly EditorSessionParticipant[];

    private readonly panel: PropertiesPanelService;
    private readonly rulePackages: RulePackageLinting;
    private readonly rendering: DocumentRendering;
    /** Where the core counts the revisions, it writes the script-tab edits no page takes. */
    private readonly coreWritesUntakenEdits: boolean;
    private readonly switchSubscription?: { dispose(): void };

    constructor(
        private readonly ports: BpmnEditorHostPorts,
        extensions: BpmnEditorHostExtensions,
        contributions: BpmnEditorContributions,
    ) {
        this.rendering = extensions.rendering;
        this.coreWritesUntakenEdits = coreCountsRevisions(extensions.rendering);
        this.bpmnService = new BpmnModelerService(
            ports.store,
            ports.documents,
            ports.picker,
            ports.statusBar,
            ports.notifier,
            ports.settings,
            {
                hostElementIdReview: ports.elementIdReview !== undefined,
                modeSwitch: extensions.modeSwitch,
                closedHistories: extensions.undoHintAfterReopen
                    ? new ClosedEditorHistories()
                    : undefined,
                // A host that owns the revision tells the core only approximate revisions.
                crossingEdits: coreCountsRevisions(extensions.rendering)
                    ? {
                          rules: new BpmnCrossingEditRules(new ModdleBpmnTextParser()),
                          routes: new BpmnJsFlowRouteLayout(),
                      }
                    : undefined,
                // Parks only where the core writes them: a parked page takes no script-tab edit.
                hiddenPages: this.coreWritesUntakenEdits ? extensions.documentSync : undefined,
            },
        );
        const loadedTemplateDirs = new LoadedTemplateDirs();
        this.templates = new BpmnElementTemplatesService(
            ports.store,
            ports.documents,
            ports.artifacts,
            ports.statusBar,
            ports.notifier,
            loadedTemplateDirs,
            ports.templateProvider,
            ports.templatePreferences && {
                preferences: ports.templatePreferences,
                workspace: ports.workspace,
            },
        );
        this.switchSubscription = ports.templatePreferences?.onDidChange(() => {
            void this.templates.refreshOffers();
        });
        this.templateInventory = new TemplateInventory(loadedTemplateDirs, ports.artifacts);
        this.layout = new BpmnLayoutService(ports.store, ports.notifier, ports.picker);
        this.elementIdReview = new ElementIdReviewService(
            ports.store,
            ports.notifier,
            ports.elementIdReview,
        );
        const lintConfigLocator = new BpmnLintConfigLocator(
            ports.workspace,
            ports.settings,
            ports.artifacts,
        );
        this.rulePackages = rulePackageLinting(ports.rulePackages, ports);
        this.rulePackageInventory = this.rulePackages.inventory;
        const lintConfig = (this.lintConfig = new BpmnLintConfigService(
            ports.store,
            ports.documents,
            lintConfigLocator,
            this.rulePackages.linter,
            ports.diagnostics ?? new NoopDiagnostics(),
            ports.statusBar,
            ports.notifier,
            ports.settings,
            this.rulePackages.approvals,
        ));
        const clipboard = new BpmnClipboardMediator(ports.store, ports.clipboard, ports.notifier);
        const settingsBroadcaster = new BpmnSettingsBroadcaster(
            ports.store,
            ports.settings,
            ports.notifier,
        );
        this.panel = new PropertiesPanelService(
            ports.store,
            extensions.propertiesPanelState,
            ports.notifier,
        );
        const logToHost = webviewLogHandler(ports.notifier, logSourceOf(ports.documents));
        const { navigation, definitionSearch, scriptEditor, codeLink } = contributions;

        const commands: CommandTable<BpmnEditorCommand> = {
            ...this.documentSyncRoutes(
                extensions.documentSync,
                scriptEditor.document,
                contributions.presence,
            ),
            DocumentImportedCommand: [
                documentImportedHandler(ports.store),
                scriptEditor.commandHandlers.DocumentImportedCommand,
            ],
            LogDebugCommand: [logToHost],
            LogInfoCommand: [logToHost],
            LogWarningCommand: [logToHost, ...this.pageEditLossHandlers(extensions.documentSync)],
            LogErrorCommand: [logToHost, ...this.failedExportHandlers(extensions.documentSync)],
            ShowInfoCommand: [showInfoHandler(ports.notifier)],
            RequestFocusCommand: [requestFocusHandler(ports.store)],
            GetDiagramAsSVGCommand: {
                ignored: "the SVG export awaits this reply outside the router",
            },
            GetElementTemplatesCommand: [getElementTemplatesHandler(this.templates)],
            GetBpmnPluginsCommand: [
                contributions.plugins?.commandHandlers.GetBpmnPluginsCommand ??
                    answerWithoutPluginsHandler(ports.store),
            ],
            GetBpmnlintConfigCommand: [getBpmnlintConfigHandler(lintConfig)],
            UpdateLintResultsCommand: [updateLintResultsHandler(lintConfig)],
            SetLintingEnabledCommand: extensions.lintingPreference
                ? [
                      setLintingEnabledHandler(
                          extensions.lintingPreference,
                          ports.settings,
                          lintConfig,
                      ),
                  ]
                : { ignored: "the host has no linting switch" },
            GetBpmnModelerSettingCommand: [
                scriptEditor.pageBooted,
                getBpmnModelerSettingHandler(settingsBroadcaster),
                scriptEditor.commandHandlers.GetBpmnModelerSettingCommand,
            ],
            ...propertiesPanelRoutes(this.panel),
            GetClipboardCommand: [getClipboardHandler(clipboard)],
            SetClipboardCommand: [setClipboardHandler(clipboard)],
            GetTextClipboardCommand: [getTextClipboardHandler(clipboard)],
            SetTextClipboardCommand: [setTextClipboardHandler(clipboard)],
            DiagramFormattedCommand: [diagramFormattedHandler(this.layout)],
            CleanupReportCommand: [cleanupReportHandler(this.layout)],
            ElementIdProposalsCommand: [elementIdProposalsHandler(this.elementIdReview)],
            ElementIdsAppliedCommand: [elementIdsAppliedHandler(this.elementIdReview)],
            OpenElementIdReviewCommand: [openElementIdReviewHandler(this.elementIdReview)],
            EditorSelectionChangedCommand: contributions.presence
                ? [contributions.presence.commandHandlers.EditorSelectionChangedCommand]
                : { ignored: "the host shares no selection" },
            EditorPointerMovedCommand: contributions.presence
                ? [contributions.presence.commandHandlers.EditorPointerMovedCommand]
                : { ignored: "the host shares no pointer" },
            NavigateToReferencedModelCommand: [
                navigation.commandHandlers.NavigateToReferencedModelCommand,
            ],
            GetFormReferenceStatusCommand: [
                navigation.commandHandlers.GetFormReferenceStatusCommand,
            ],
            GetFormPreviewCommand: [navigation.commandHandlers.GetFormPreviewCommand],
            SearchWorkspaceDefinitionsCommand: [
                definitionSearch.commandHandlers.SearchWorkspaceDefinitionsCommand,
            ],
            OpenScriptEditorCommand: [scriptEditor.commandHandlers.OpenScriptEditorCommand],
            OpenScriptEditorsCommand: [scriptEditor.commandHandlers.OpenScriptEditorsCommand],
            UpdateScriptSourceCommand: [scriptEditor.commandHandlers.UpdateScriptSourceCommand],
            UpdateScriptVariablesCommand: [
                scriptEditor.commandHandlers.UpdateScriptVariablesCommand,
            ],
            NavigateToImplementationCommand: [
                codeLink.commandHandlers.NavigateToImplementationCommand,
            ],
            SyncActivitiesCommand: [codeLink.commandHandlers.SyncActivitiesCommand],
        };
        this.router = WebviewMessageRouter.fromTable(commands);

        this.participants = [
            renderParticipantFor(extensions.rendering, this.bpmnService, ".bpmn", ports.notifier),
            navigation.participant,
            definitionSearch.participant,
            new ElementTemplatesParticipant(this.templates, ports.artifacts, ports.notifier),
            new BpmnlintParticipant(lintConfig, lintConfigLocator, ports.statusBar, ports.notifier),
            new BpmnSettingsParticipant(settingsBroadcaster),
            new EngineVersionStatusBarParticipant(ports.statusBar, ports.documents),
            contributions.deploymentStatus,
            scriptEditor.participant,
            codeLink.participant,
            new ElementIdReviewParticipant(this.elementIdReview),
            ...(contributions.presence ? [contributions.presence.participant] : []),
            ...(contributions.plugins ? [contributions.plugins.participant] : []),
        ];
    }

    initialPanelVisible(): boolean {
        return this.panel.getPersistedPanelVisibility();
    }

    /**
     * Shows content the core wrote into an open editor through an unguarded
     * {@link EditorSessionDocuments.write}. Only a `host-driven` host needs this: it reports
     * no change for the core's own write. On the other hosts that change renders,
     * which a guarded write would suppress.
     */
    async renderCoreWrite(editorId: string): Promise<void> {
        if (this.rendering === "host-driven" && this.ports.store.hasEditor(editorId)) {
            // The host did not advance its revision for this write; a local bump
            // would make it reject every later sync from the page.
            await this.bpmnService.display(editorId);
        }
    }

    dispose(): void {
        this.switchSubscription?.dispose();
        this.templates.dispose();
        this.lintConfig.dispose();
        this.rulePackages.dispose();
    }

    /** A host whose own plumbing owns the document reports its own failed export. */
    private failedExportHandlers(
        documentSync: ModelerDocumentSync | undefined,
    ): MessageHandler<LogErrorCommand>[] {
        return documentSync ? [failedExportHandler(documentSync.droppedEdits)] : [];
    }

    /** Only the BPMN page reports the edits it lost, and only where the core owns the document. */
    private pageEditLossHandlers(
        documentSync: ModelerDocumentSync | undefined,
    ): MessageHandler<LogWarningCommand>[] {
        return documentSync ? [pageEditLossHandler(documentSync.droppedEdits)] : [];
    }

    private documentSyncRoutes(
        documentSync: ModelerDocumentSync | undefined,
        scriptEdits: CoreWrittenEdits,
        presence: BpmnEditorContributions["presence"],
    ): CommandTable<DocumentSyncCommand> {
        if (!documentSync) {
            const ownPlumbing = { ignored: "the host's own plumbing owns the document" };
            return {
                GetBpmnFileCommand: ownPlumbing,
                SyncDocumentCommand: ownPlumbing,
                DocumentFlushedCommand: ownPlumbing,
            };
        }
        scriptEdits.serve(
            documentSync.droppedEdits,
            this.coreWritesUntakenEdits ? this.bpmnService : undefined,
        );
        documentSync.pendingEdits.serve(".bpmn", this.bpmnService, scriptEdits);
        return {
            GetBpmnFileCommand: [
                displayDocumentHandler(
                    this.bpmnService,
                    this.ports.notifier,
                    "Bpmn modeler is ready",
                    this.ports.store,
                ),
                resumeElementIdReviewHandler(this.elementIdReview),
                ...(presence ? [presence.commandHandlers.GetBpmnFileCommand] : []),
            ],
            SyncDocumentCommand: [syncDocumentHandler(this.bpmnService, documentSync.droppedEdits)],
            DocumentFlushedCommand: [documentFlushedHandler(documentSync.flushes)],
        };
    }
}
