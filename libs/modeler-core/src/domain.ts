/**
 * The pure part of `@miragon/bpmn-modeler-core` that the hosts' `domain/` files
 * import: `domain/` modules only, so the repo spec reads it as a pure module.
 */
export {
    CACHED_PLUGIN_FILE_PATTERN,
    type PluginApproval,
} from "./bpmnPlugins/domain/pluginApproval";
export type { DeploymentStatePatch, RawDeploymentState } from "./deployment/domain/deploymentState";
export { type DocumentWriteOutcome, sameDocumentText } from "./editorSession/domain/documentWrite";
export { OwnMergedEdits } from "./editorSession/domain/ownMergedEdits";
export { isFullCommitHash, shortCommitHash } from "./diff/domain/commitHash";
export type { DiffRevision } from "./diff/domain/DiffRevision";
export type { MergeSideTitle } from "./diff/domain/mergeSideNames";
export type { ActionNoticeTone } from "./kernel/domain/actionNotice";
export { LOCAL_HOST } from "./kernel/domain/allowance";
export { escapeRegExpLiteral } from "./kernel/domain/escapeRegExpLiteral";
export type { MarketplaceSettingsEntry, RawModelerSettings } from "./kernel/domain/modelerSettings";
export type { ProjectScope } from "./kernel/domain/projectScopes";
export { relativeToRoot } from "./kernel/domain/rootContainment";
export type { StatusSlot, StatusView } from "./kernel/domain/statusView";
export type { TemplateSwitch } from "./kernel/domain/templatePreferences";
export { toWorkspacePath } from "./kernel/domain/workspacePath";
export type { ElementIdReviewView } from "./modeler/bpmn/domain/elementIdReviewView";
export type { GlobalFunctionDef, MethodDef } from "./scriptTask/domain/scriptApi";
export { ScriptAgreement } from "./scriptTask/domain/scriptAgreement";
export type {
    MarketplaceAddAnswer,
    MarketplaceAddPrompt,
} from "./template-marketplace/domain/marketplacePrompts";
export type {
    MarketplaceRegistrations,
    MarketplaceScope,
} from "./template-marketplace/domain/marketplaceRegistrations";
