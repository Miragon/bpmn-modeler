import type {
    AddOnActionResultQuery,
    AddOnCatalogQuery,
    AddOnAboutQuery,
    AddOnRequestCommand,
    BrandModeQuery,
    GetAddOnCatalogCommand,
    GetAddOnAboutCommand,
    OpenAddOnDetailCommand,
    RevealAddOnsQuery,
    ShowAddOnQuery,
} from "./addOnsView";
import type {
    ApplyDmnDiffHighlightsQuery,
    DmnDiffScrollChangedCommand,
    DmnDiffViewChangedCommand,
    SyncDmnDiffScrollQuery,
    SyncDmnDiffViewQuery,
} from "./dmnDiffMessages";
import type {
    ApplyMergeStatesQuery,
    BuildMergeResultCommand,
    CompareMergeResultCommand,
    MergePaneCommandsChangedCommand,
    MergeStepListChangedCommand,
    OpenElementXmlMergeCommand,
    PickMergeSideCommand,
    RunMergePaneCommandQuery,
    SwitchMergeComparisonCommand,
    UnpickMergeCommand,
} from "./mergePaneMessages";
import type {
    DocumentFlushedCommand,
    DocumentImportedCommand,
    FlushDocumentQuery,
    LogDebugCommand,
    LogErrorCommand,
    LogInfoCommand,
    LogWarningCommand,
    ReleaseDocumentFlushQuery,
    RequestFocusCommand,
    ShowInfoCommand,
    SyncDocumentCommand,
    TakeFocusQuery,
} from "./messages";
import type {
    AdditionalFilesQuery,
    ApplyDiffHighlightsQuery,
    BpmnFileQuery,
    BpmnLintDisabledQuery,
    BpmnModelerSettingQuery,
    BpmnPluginsQuery,
    BpmnlintInPageQuery,
    BpmnlintResultsQuery,
    CleanupDiagramQuery,
    CleanupReportCommand,
    ClipboardQuery,
    CreateTargetCommand,
    CursorChangedCommand,
    DiffPlaneChangedCommand,
    DiffSelectionChangedCommand,
    DeleteTargetCommand,
    DeployCommand,
    DeploymentResultQuery,
    DeploymentTargetsQuery,
    DiagramFormattedCommand,
    DiffReadyCommand,
    DmnFileQuery,
    DmnModelerSettingQuery,
    EditorHistoryStepQuery,
    EditorPointerMovedCommand,
    EditorSelectionChangedCommand,
    ElementTemplateFileQuery,
    ElementTemplatesQuery,
    FocusElementQuery,
    FormDefaultsQuery,
    FormFileQuery,
    FormInputValuesQuery,
    FormReferenceStatusQuery,
    FormPreviewQuery,
    GetFormPreviewCommand,
    FormatDiagramQuery,
    ElementIdConventionQuery,
    ElementIdProposalsQuery,
    ApplyElementIdsQuery,
    CloseElementIdReviewQuery,
    ElementIdProposalsCommand,
    ElementIdsAppliedCommand,
    OpenElementIdReviewCommand,
    GetBpmnFileCommand,
    GetBpmnModelerSettingCommand,
    GetBpmnlintConfigCommand,
    GetClipboardCommand,
    GetDiagramAsSVGCommand,
    GetDmnFileCommand,
    GetDmnModelerSettingCommand,
    GetElementTemplatesCommand,
    GetBpmnPluginsCommand,
    GetElementTemplateFileCommand,
    GetFormFileCommand,
    GetFormInputValuesCommand,
    GetFormReferenceStatusCommand,
    GetPropertiesPanelStateCommand,
    GetTextClipboardCommand,
    HiddenElementTemplatesQuery,
    ImplementationStatusQuery,
    LanguageQuery,
    NewModelEngineDismissedQuery,
    NavigateToImplementationCommand,
    NavigateToReferencedModelCommand,
    OpenAllScriptTasksQuery,
    OpenScriptEditorCommand,
    OpenScriptEditorsCommand,
    OpenTargetsFileCommand,
    PeerPresenceQuery,
    ProcessDefinitionKeyQuery,
    PropertiesPanelStateQuery,
    RequestAdditionalFilesCommand,
    RequestFormDefaultsCommand,
    RequestPayloadFilesCommand,
    RequestStoredCredentialsCommand,
    SaveTargetCommand,
    SearchWorkspaceDefinitionsCommand,
    SelectTargetCommand,
    SelectedPayloadFileQuery,
    SetClipboardCommand,
    SetLintingEnabledCommand,
    SetPropertiesPanelStateCommand,
    SetTextClipboardCommand,
    ShowElementXmlChangesCommand,
    StartInstanceCommand,
    StartInstanceResultQuery,
    StoredCredentialsQuery,
    SwapCompareSidesCommand,
    SyncActivitiesCommand,
    SyncCursorQuery,
    SyncDiffPlaneQuery,
    SyncDiffSelectionQuery,
    SyncViewportQuery,
    TargetSavedQuery,
    TextClipboardQuery,
    UpdateFormOutputValuesCommand,
    UpdateLintResultsCommand,
    UpdateOpenScriptEditorsQuery,
    UpdateScriptContentQuery,
    UpdateScriptFormatQuery,
    UpdateScriptSourceCommand,
    UpdateScriptVariablesCommand,
    ViewportChangedCommand,
    WorkspaceDefinitionsQuery,
} from "./modeler";

export type ProtocolQuery =
    | FlushDocumentQuery
    | ReleaseDocumentFlushQuery
    | TakeFocusQuery
    | BpmnFileQuery
    | NewModelEngineDismissedQuery
    | DmnFileQuery
    | FormFileQuery
    | FormInputValuesQuery
    | ElementTemplateFileQuery
    | ElementTemplatesQuery
    | HiddenElementTemplatesQuery
    | BpmnPluginsQuery
    | BpmnlintResultsQuery
    | BpmnLintDisabledQuery
    | BpmnlintInPageQuery
    | FocusElementQuery
    | EditorHistoryStepQuery
    | BpmnModelerSettingQuery
    | DmnModelerSettingQuery
    | PropertiesPanelStateQuery
    | ClipboardQuery
    | TextClipboardQuery
    | UpdateScriptFormatQuery
    | UpdateScriptContentQuery
    | UpdateOpenScriptEditorsQuery
    | PeerPresenceQuery
    | LanguageQuery
    | ImplementationStatusQuery
    | FormReferenceStatusQuery
    | FormPreviewQuery
    | WorkspaceDefinitionsQuery
    | OpenAllScriptTasksQuery
    | FormatDiagramQuery
    | CleanupDiagramQuery
    | ElementIdConventionQuery
    | ElementIdProposalsQuery
    | ApplyElementIdsQuery
    | CloseElementIdReviewQuery
    | FormDefaultsQuery
    | DeploymentResultQuery
    | StoredCredentialsQuery
    | AdditionalFilesQuery
    | DeploymentTargetsQuery
    | TargetSavedQuery
    | StartInstanceResultQuery
    | SelectedPayloadFileQuery
    | ProcessDefinitionKeyQuery
    | ApplyDiffHighlightsQuery
    | SyncViewportQuery
    | SyncCursorQuery
    | SyncDiffPlaneQuery
    | SyncDiffSelectionQuery
    | ApplyMergeStatesQuery
    | RunMergePaneCommandQuery
    | ApplyDmnDiffHighlightsQuery
    | SyncDmnDiffViewQuery
    | SyncDmnDiffScrollQuery
    | AddOnCatalogQuery
    | AddOnActionResultQuery
    | RevealAddOnsQuery
    | ShowAddOnQuery
    | AddOnAboutQuery
    | BrandModeQuery;

export type ProtocolCommand =
    | SyncDocumentCommand
    | DocumentFlushedCommand
    | DocumentImportedCommand
    | LogDebugCommand
    | LogInfoCommand
    | LogWarningCommand
    | LogErrorCommand
    | ShowInfoCommand
    | RequestFocusCommand
    | GetBpmnFileCommand
    | GetDiagramAsSVGCommand
    | GetDmnFileCommand
    | GetFormFileCommand
    | GetFormInputValuesCommand
    | UpdateFormOutputValuesCommand
    | GetElementTemplateFileCommand
    | GetElementTemplatesCommand
    | GetBpmnPluginsCommand
    | GetBpmnlintConfigCommand
    | GetBpmnModelerSettingCommand
    | GetDmnModelerSettingCommand
    | GetPropertiesPanelStateCommand
    | SetPropertiesPanelStateCommand
    | SetLintingEnabledCommand
    | UpdateLintResultsCommand
    | GetClipboardCommand
    | NavigateToReferencedModelCommand
    | GetFormReferenceStatusCommand
    | SearchWorkspaceDefinitionsCommand
    | GetFormPreviewCommand
    | NavigateToImplementationCommand
    | SyncActivitiesCommand
    | SetClipboardCommand
    | GetTextClipboardCommand
    | SetTextClipboardCommand
    | OpenScriptEditorCommand
    | DiagramFormattedCommand
    | CleanupReportCommand
    | ElementIdProposalsCommand
    | ElementIdsAppliedCommand
    | OpenElementIdReviewCommand
    | EditorSelectionChangedCommand
    | EditorPointerMovedCommand
    | OpenScriptEditorsCommand
    | UpdateScriptSourceCommand
    | UpdateScriptVariablesCommand
    | RequestFormDefaultsCommand
    | DeployCommand
    | RequestAdditionalFilesCommand
    | RequestStoredCredentialsCommand
    | SelectTargetCommand
    | SaveTargetCommand
    | CreateTargetCommand
    | DeleteTargetCommand
    | OpenTargetsFileCommand
    | StartInstanceCommand
    | RequestPayloadFilesCommand
    | ViewportChangedCommand
    | CursorChangedCommand
    | DiffPlaneChangedCommand
    | DiffSelectionChangedCommand
    | ShowElementXmlChangesCommand
    | DiffReadyCommand
    | MergeStepListChangedCommand
    | PickMergeSideCommand
    | UnpickMergeCommand
    | OpenElementXmlMergeCommand
    | BuildMergeResultCommand
    | CompareMergeResultCommand
    | SwitchMergeComparisonCommand
    | MergePaneCommandsChangedCommand
    | SwapCompareSidesCommand
    | DmnDiffViewChangedCommand
    | DmnDiffScrollChangedCommand
    | GetAddOnCatalogCommand
    | AddOnRequestCommand
    | OpenAddOnDetailCommand
    | GetAddOnAboutCommand;

export type ProtocolMessage = ProtocolQuery | ProtocolCommand;

export type ProtocolMessageType = ProtocolMessage["type"];

export type ProtocolCommandType = ProtocolCommand["type"];

export type MessageOfType<TType extends ProtocolMessageType> = Extract<
    ProtocolMessage,
    { type: TType }
>;

export function isMessageOfType<TType extends ProtocolMessageType>(
    message: { type?: unknown } | null | undefined,
    type: TType,
): message is MessageOfType<TType> {
    return message?.type === type;
}

/** Inbound messages are untrusted JSON; narrowing happens per `case` on the result. */
export function asProtocolMessage(message: { type: string }): ProtocolMessage {
    return message as ProtocolMessage;
}
