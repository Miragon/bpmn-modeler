/**
 * Modeler-specific messages for the VS Code extension ↔ webview communication protocol.
 *
 * Extends the base {@link Query} and {@link Command} abstractions from {@link messages.ts}
 * with all concrete message types required by the BPMN, DMN, and form modeler features:
 *
 * Queries (extension host → webview):
 * - {@link BpmnFileQuery}                 — deliver BPMN XML and detected engine type for rendering
 * - {@link NewModelEngineDismissedQuery}  — the file is empty and the platform prompt was dismissed
 * - {@link DmnFileQuery}                  — deliver DMN XML for rendering
 * - {@link FormFileQuery}                 — deliver Camunda Form JSON for rendering
 * - {@link ElementTemplateFileQuery}      — deliver element-template JSON for the preview
 * - {@link FormInputValuesQuery}          — deliver ephemeral form preview input data
 * - {@link ElementTemplatesQuery}         — deliver the resolved element-template list and the hidden templates
 * - {@link HiddenElementTemplatesQuery}   — replace the hidden templates without re-sending the list
 * - {@link BpmnPluginsQuery}              — deliver the approved bpmn-js plugins as loadable URLs
 * - {@link BpmnlintResultsQuery}          — deliver host-computed bpmnlint results (or null to deactivate)
 * - {@link BpmnlintInPageQuery}           — tell the webview to run its in-page linter (zero-config default, or a covered workspace config)
 * - {@link BpmnModelerSettingQuery}       — deliver modeler settings (e.g. alignToOrigin)
 * - {@link DmnModelerSettingQuery}         — deliver DMN modeler settings (colorTheme only)
 * - {@link PropertiesPanelStateQuery}     — deliver the global default visibility of the properties panel
 * - {@link ClipboardQuery}                — deliver clipboard text (host mediates sandboxed reads)
 * - {@link UpdateScriptContentQuery}      — push updated script content from a virtual editor to the modeler
 * - {@link UpdateScriptFormatQuery}       — push a script-format choice (Quick-Pick) back to the modeler
 * - {@link ImplementationStatusQuery}     — push the per-activity implementation-resolution map for context-pad visibility
 * - {@link FormatDiagramQuery}            — rearrange the diagram (DI only), one undo step
 * - {@link CleanupDiagramQuery}           — report, or on confirmation remove, diagram garbage
 * - {@link ElementIdConventionQuery}      — deliver the lint rule's convention for IDs generated from names
 * - {@link ElementIdProposalsQuery}       — list the review's rows for the host's panel, and keep it posted
 * - {@link ApplyElementIdsQuery}          — rename the rows the host's panel left checked
 * - {@link CloseElementIdReviewQuery}     — stop posting the review's rows
 * - {@link PeerPresenceQuery}             — deliver who else works on the document, as a full snapshot
 * - {@link WorkspaceDefinitionsQuery}     — answer a definition search with matches from other models
 *
 * Commands (webview → extension host):
 * - {@link GetBpmnFileCommand}                — webview is ready; request the BPMN file
 * - {@link GetDmnFileCommand}                 — webview is ready; request the DMN file
 * - {@link GetFormFileCommand}                — webview is ready; request the form file
 * - {@link GetElementTemplateFileCommand}     — preview is ready; request the template file
 * - {@link GetFormInputValuesCommand}         — request ephemeral form preview input data
 * - {@link UpdateFormOutputValuesCommand}     — publish current form preview output data
 * - {@link GetElementTemplatesCommand}        — request the current element-template list
 * - {@link GetBpmnPluginsCommand}             — request the approved bpmn-js plugins before the modeler is built
 * - {@link GetBpmnlintConfigCommand}          — webview is ready; trigger a host lint pass
 * - {@link DiagramFormattedCommand}           — outcome of a format attempt, successful or not
 * - {@link CleanupReportCommand}              — what a cleanup found, and whether it was applied
 * - {@link ElementIdProposalsCommand}         — the review's rows for the host's panel
 * - {@link ElementIdsAppliedCommand}          — the host's review renamed its IDs
 * - {@link OpenElementIdReviewCommand}        — the ID field's link asks for the host's review
 * - {@link EditorSelectionChangedCommand}     — what the editor's user selects, for the others in the document's room
 * - {@link EditorPointerMovedCommand}         — where the editor's user points, while someone in the document's room can see it
 * - {@link GetBpmnModelerSettingCommand}      — request current modeler settings
 * - {@link GetDmnModelerSettingCommand}       — request current DMN modeler settings
 * - {@link GetPropertiesPanelStateCommand}    — request the global properties-panel visibility default
 * - {@link SetPropertiesPanelStateCommand}    — report a user toggle so the host can update the global default
 * - {@link UpdateLintResultsCommand}          — push the webview's own in-page lint findings back to the host
 * - {@link GetClipboardCommand}               — request clipboard text from the host
 * - {@link SetClipboardCommand}               — ask the host to write text to the clipboard
 * - {@link GetDiagramAsSVGCommand}            — request an SVG export of the current diagram
 * - {@link OpenScriptEditorCommand}           — request the host to open a script task in a VS Code editor
 * - {@link UpdateScriptVariablesCommand}      — push the re-extracted process-variable model to the host
 * - {@link NavigateToReferencedModelCommand}  — jump to the referenced BPMN/DMN/form file
 * - {@link NavigateToImplementationCommand}   — jump to the source file implementing a task
 * - {@link SyncActivitiesCommand}             — push the diagram's task implementation references so the host maintains the activity→code map
 * - {@link SearchWorkspaceDefinitionsCommand} — search other models for messages, signals, errors or escalations
 *
 * @see messages.ts for the base {@link Query} and {@link Command} classes.
 */
import type { EditorHistoryStep } from "./editorHistory";
import { Command, Query } from "./messages";
import { DEFAULT_FORM_PREVIEW_AUTOMATIC } from "@miragon/bpmn-modeler-types/domain";
import type {
    BpmnlintConfig,
    BpmnModelerSetting,
    BpmnViewerMode,
    CanvasPresence,
    CleanupOutcome,
    DefinitionKind,
    DetectedEngine,
    SurfaceMode,
    DiffCounts,
    DiffOrigin,
    DiffSide,
    MergeSide,
    DmnModelerSetting,
    ElementIdConventionOptions,
    ElementIdProposalsStatus,
    ElementIdRow,
    ElementTemplateRef,
    Engine,
    ImplementationEntry,
    ImplementationKind,
    LayoutDiagnostic,
    LayoutErrorCode,
    LayoutStatus,
    LintResults,
    OpenScriptEditorRef,
    Peer,
    ReferenceKind,
    ScriptKind,
    ScriptTaskScript,
    VariableDef,
    Viewport,
    WorkspaceDefinition,
    FormPreviewResult,
} from "@miragon/bpmn-modeler-types/domain";

// =================================== Queries ==================================>
export class BpmnFileQuery extends Query<"BpmnFileQuery"> {
    /** In `viewerMode: "modeler"` a blank content is a document someone emptied: the core sets up a new file first. */
    public readonly content: string;

    /**
     * The detected execution platform, or `undefined` for an engine-neutral
     * (untagged) model — the surface routes View/Design/Implement off this.
     */
    public readonly engine: DetectedEngine;

    /**
     * Rendering mode. Defaults to `"modeler"` for backward compatibility; set
     * to `"viewer"` when the pane is one half of a git diff view.
     */
    public readonly viewerMode: BpmnViewerMode;
    public readonly documentRevision: number;

    /**
     * Seed for the editor's initial mode when it has no persisted mode. A
     * one-shot hint (not live-pushed): the webview resolves it against the
     * engine and its own saved state via `resolveInitialMode`.
     */
    public readonly defaultMode?: SurfaceMode;

    /**
     * The configured UI locale, applied by the webview before its first import
     * so a non-English locale needs no re-import. Only the initial query seeds
     * it; runtime changes still arrive as `LanguageQuery`.
     */
    public readonly locale?: string;

    /** The host shows the element ID review in its own panel, so the ID field's link asks it to. */
    public readonly hostElementIdReview?: boolean;

    /**
     * `false`: the host offers no View / Design / Implement switch, so the
     * editor opens at the engine's default mode. Absent: it offers one.
     */
    public readonly modeSwitch?: boolean;

    /**
     * An editor of this file closed holding its own undo history earlier in
     * this window session, so this one starts without that history.
     */
    public readonly reopenedWithoutHistory?: boolean;

    /**
     * The page is kept hidden behind another tab: it imports at the hidden
     * cadence until a post without this mark.
     */
    public readonly hidden?: boolean;

    /**
     * The `syncId` of the last sync the host was done with when it read
     * `content`, whatever became of it: written, merged, refused or failed.
     * `null`: none yet. Absent: the host merges no crossing edit and answers
     * none.
     */
    public readonly settledSync?: string | null;

    constructor(
        content: string,
        engine: DetectedEngine,
        viewerMode: BpmnViewerMode = "modeler",
        documentRevision = 0,
        hostOffer: Pick<
            BpmnFileQuery,
            | "defaultMode"
            | "locale"
            | "hostElementIdReview"
            | "modeSwitch"
            | "reopenedWithoutHistory"
            | "hidden"
            | "settledSync"
        > = {},
    ) {
        super("BpmnFileQuery");
        this.content = content;
        this.engine = engine;
        this.viewerMode = viewerMode;
        this.documentRevision = documentRevision;
        this.defaultMode = hostOffer.defaultMode;
        this.locale = hostOffer.locale;
        this.hostElementIdReview = hostOffer.hostElementIdReview;
        this.modeSwitch = hostOffer.modeSwitch;
        this.reopenedWithoutHistory = hostOffer.reopenedWithoutHistory;
        this.hidden = hostOffer.hidden;
        this.settledSync = hostOffer.settledSync;
    }
}

/**
 * The file is empty and the user dismissed the execution platform prompt, so
 * there is no diagram to send. The page offers to ask again, which it does by
 * posting {@link GetBpmnFileCommand} once more.
 */
export class NewModelEngineDismissedQuery extends Query<"NewModelEngineDismissedQuery"> {
    /** The configured UI locale: no {@link BpmnFileQuery} has seeded it yet. */
    public readonly locale?: string;

    constructor(locale?: string) {
        super("NewModelEngineDismissedQuery");
        this.locale = locale;
    }
}

export class DmnFileQuery extends Query<"DmnFileQuery"> {
    public readonly content: string;
    public readonly documentRevision: number;

    constructor(content: string, documentRevision = 0) {
        super("DmnFileQuery");
        this.content = content;
        this.documentRevision = documentRevision;
    }
}

export class FormFileQuery extends Query<"FormFileQuery"> {
    public readonly content: string;
    public readonly documentRevision: number;

    constructor(content: string, documentRevision = 0) {
        super("FormFileQuery");
        this.content = content;
        this.documentRevision = documentRevision;
    }
}

/** The raw text of an element-template file; the page parses it, so a broken edit still arrives. */
export class ElementTemplateFileQuery extends Query<"ElementTemplateFileQuery"> {
    public readonly content: string;
    /** The configured UI locale, applied before the first render; later changes come as {@link LanguageQuery}. */
    public readonly locale?: string;
    /** The revision the builder's edits are made on; a read-only preview has no use for it. */
    public readonly documentRevision?: number;
    /** The file's name, which a new template's name starts from. */
    public readonly fileName?: string;

    constructor(content: string, locale?: string, documentRevision?: number, fileName?: string) {
        super("ElementTemplateFileQuery");
        this.content = content;
        this.locale = locale;
        this.documentRevision = documentRevision;
        this.fileName = fileName;
    }
}

/** Delivers the current in-memory process variables used to render a form preview. */
export class FormInputValuesQuery extends Query<"FormInputValuesQuery"> {
    public readonly content: string;

    constructor(content: string) {
        super("FormInputValuesQuery");
        this.content = content;
    }
}

export class ElementTemplatesQuery extends Query<"ElementTemplatesQuery"> {
    public readonly elementTemplates: object[];
    /** Kept out of new choices; elements that already use one keep it. */
    public readonly hiddenTemplates: ElementTemplateRef[];

    constructor(elementTemplates: object[], hiddenTemplates: ElementTemplateRef[]) {
        super("ElementTemplatesQuery");
        this.elementTemplates = elementTemplates;
        this.hiddenTemplates = hiddenTemplates;
    }
}

/**
 * The hidden templates alone, so a change neither re-validates the template
 * list nor reports its rejections again.
 */
export class HiddenElementTemplatesQuery extends Query<"HiddenElementTemplatesQuery"> {
    public readonly hiddenTemplates: ElementTemplateRef[];

    constructor(hiddenTemplates: ElementTemplateRef[]) {
        super("HiddenElementTemplatesQuery");
        this.hiddenTemplates = hiddenTemplates;
    }
}

/** A bpmn-js plugin the user approved, as URLs the webview can load. */
export interface BpmnPluginAsset {
    readonly name: string;
    readonly scriptUrl: string;
    readonly styleUrl?: string;
}

/**
 * Answers {@link GetBpmnPluginsCommand}. Modules are fixed when a modeler is
 * built, so the webview waits for this before it creates a surface.
 */
export class BpmnPluginsQuery extends Query<"BpmnPluginsQuery"> {
    public readonly plugins: BpmnPluginAsset[];

    constructor(plugins: BpmnPluginAsset[]) {
        super("BpmnPluginsQuery");
        this.plugins = plugins;
    }
}

/**
 * Delivers the host-computed bpmnlint results for the open document so the
 * webview only renders overlays — it no longer runs the linter itself.
 *
 * Linting moved to the extension host (a full Node context) so it can resolve
 * custom `bpmnlint-plugin-*` rules and `plugin:<pkg>/recommended` configs against the
 * workspace `node_modules` exactly like the bpmnlint CLI — the browser bundle
 * could only ever see the built-in rules baked into it. A `null` result tells the
 * webview to deactivate linting and hide the lint button (no `.bpmnlintrc` found,
 * or a read/parse failure), keeping the no-config experience identical to today.
 */
export class BpmnlintResultsQuery extends Query<"BpmnlintResultsQuery"> {
    public readonly results: LintResults | null;

    constructor(results: LintResults | null) {
        super("BpmnlintResultsQuery");
        this.results = results;
    }
}

/**
 * Tells the webview the user has switched linting **off** (the
 * `miragon.bpmnModeler.linting.enabled` setting is `false`), as opposed to
 * linting merely being inactive (no `.bpmnlintrc`, or a host failure), which
 * {@link BpmnlintResultsQuery} with `null` already signals.
 *
 * The distinction matters for the webview affordance: an *inactive* linter
 * hides its chip entirely, but a *disabled* one shows the chip switched off,
 * so the user can turn it back on from inside the canvas. Carries no payload;
 * the state is the message.
 */
export class BpmnLintDisabledQuery extends Query<"BpmnLintDisabledQuery"> {
    constructor() {
        super("BpmnLintDisabledQuery");
    }
}

/**
 * Tells the webview to run its **own in-page** linter. Two tiers travel on this
 * one message:
 *
 *  - **Payload-free** (zero-config default tier) — no workspace `.bpmnlintrc`:
 *    the webview's {@link BrowserLinter} derives the engine-aware zero-config
 *    default from the live modeler itself, so nothing has to travel.
 *  - **With `config`** (covered workspace tier) — a workspace `.bpmnlintrc`
 *    exists and the host's
 *    escalation pre-check ({@link staticUnresolvedModdleExtensions}) proved the
 *    bundled resolver can cover it: the host lints it in-page against the
 *    supplied `config` instead of running the Node linter on every edit. If the
 *    webview then reports non-empty `unresolved`, the host escalates that session
 *    to the Node linter and supersedes the in-page run.
 *
 * `configToken` is an opaque per-session version stamp echoed back on
 * {@link UpdateLintResultsCommand} so a stale in-page run against config V1 can
 * never (de-)escalate a freshly edited V2 (the host mints a new token per config
 * version). The webview treats it as an opaque value — store and echo, never
 * interpret. Both fields are absent for the payload-free tier.
 *
 * The webview then pushes its findings back through {@link UpdateLintResultsCommand}.
 * A workspace-config session that the host lints host-side (escalated tier)
 * pushes results instead, and any such push wins: {@link BpmnlintResultsQuery} /
 * {@link BpmnLintDisabledQuery} switch the webview back to the external tier and
 * supersede an in-page run.
 */
export class BpmnlintInPageQuery extends Query<"BpmnlintInPageQuery"> {
    public readonly config?: BpmnlintConfig;

    public readonly configToken?: string;

    constructor(config?: BpmnlintConfig, configToken?: string) {
        super("BpmnlintInPageQuery");
        this.config = config;
        this.configToken = configToken;
    }
}

/**
 * Centres the canvas on an element by id. VS Code strips the range for custom
 * editors and fires no diagnostic-click event, so a Problems-panel bpmnlint
 * finding reaches its element through a command link that posts this instead.
 */
export class FocusElementQuery extends Query<"FocusElementQuery"> {
    public readonly elementId: string;

    constructor(elementId: string) {
        super("FocusElementQuery");
        this.elementId = elementId;
    }
}

/**
 * Takes one step of the page's own undo history, for a key or command the
 * host got while the page could not see the key itself, as on the editor's tab.
 */
export class EditorHistoryStepQuery extends Query<"EditorHistoryStepQuery"> {
    public readonly step: EditorHistoryStep;

    constructor(step: EditorHistoryStep) {
        super("EditorHistoryStepQuery");
        this.step = step;
    }
}

export class BpmnModelerSettingQuery extends Query<"BpmnModelerSettingQuery"> {
    public readonly setting: BpmnModelerSetting;

    constructor(
        setting: BpmnModelerSetting,
        public readonly formPreviewAutomatic = DEFAULT_FORM_PREVIEW_AUTOMATIC,
    ) {
        super("BpmnModelerSettingQuery");
        this.setting = setting;
    }
}

export class DmnModelerSettingQuery extends Query<"DmnModelerSettingQuery"> {
    public readonly setting: DmnModelerSetting;

    constructor(setting: DmnModelerSetting) {
        super("DmnModelerSettingQuery");
        this.setting = setting;
    }
}

/**
 * Delivers the globally persisted default visibility of the BPMN properties
 * panel to a newly opened webview.  The webview uses this value only when its
 * own webview state has no `panelVisible` entry yet — once a live webview has
 * its own state, it ignores further global changes so that toggling the panel
 * on one side-by-side diagram does not affect its neighbour.
 */
export class PropertiesPanelStateQuery extends Query<"PropertiesPanelStateQuery"> {
    public readonly visible: boolean;

    constructor(visible: boolean) {
        super("PropertiesPanelStateQuery");
        this.visible = visible;
    }
}

/**
 * Answers a {@link GetClipboardCommand} with the system clipboard text. Every
 * request is answered; a failed read answers with empty text.
 */
export class ClipboardQuery extends Query<"ClipboardQuery"> {
    public readonly text: string;

    constructor(text: string) {
        super("ClipboardQuery");
        this.text = text;
    }
}

/**
 * Answers a {@link GetTextClipboardCommand} with the system clipboard text.
 * Every request is answered; a failed read answers with empty text.
 */
export class TextClipboardQuery extends Query<"TextClipboardQuery"> {
    public readonly text: string;

    constructor(text: string) {
        super("TextClipboardQuery");
        this.text = text;
    }
}

/**
 * Persists a script-format choice (e.g. picked via Quick-Pick when the
 * BPMN model had no language set yet) back to the BPMN model so subsequent
 * opens skip the prompt. Mirrors {@link UpdateScriptContentQuery}'s
 * addressing scheme.
 */
export class UpdateScriptFormatQuery extends Query<"UpdateScriptFormatQuery"> {
    public readonly elementId: string;

    public readonly kind: ScriptKind;

    public readonly listenerIndex: number | undefined;

    public readonly scriptFormat: string;

    constructor(
        elementId: string,
        kind: ScriptKind,
        listenerIndex: number | undefined,
        scriptFormat: string,
    ) {
        super("UpdateScriptFormatQuery");
        this.elementId = elementId;
        this.kind = kind;
        this.listenerIndex = listenerIndex;
        this.scriptFormat = scriptFormat;
    }
}

/**
 * Delivers updated script content from a virtual VS Code editor back to the
 * BPMN modeler webview so it can write the change into the right moddle
 * property and persist it through the bpmn-js command stack.
 *
 * For listener kinds, {@link listenerIndex} addresses the listener within
 * the parent's filtered list of listeners of that specific type.
 */
export class UpdateScriptContentQuery extends Query<"UpdateScriptContentQuery"> {
    public readonly elementId: string;

    public readonly kind: ScriptKind;

    public readonly listenerIndex: number | undefined;

    public readonly content: string;

    constructor(
        elementId: string,
        kind: ScriptKind,
        listenerIndex: number | undefined,
        content: string,
    ) {
        super("UpdateScriptContentQuery");
        this.elementId = elementId;
        this.kind = kind;
        this.listenerIndex = listenerIndex;
        this.content = content;
    }
}

/**
 * Broadcasts the host's *full* set of currently-open inline-script editors for
 * one BPMN editor so the webview can make the matching properties-panel script
 * fields read-only (single-writer arbitration): while a script tab owns the
 * content, a panel edit would be silently clobbered by the next keystroke
 * streamed from that tab.
 *
 * A full-set broadcast (not a delta) is sent on every open/close/handshake:
 * the webview reloads whenever the host hides and re-shows it, wiping any
 * incremental lock state, so only an idempotent replace stays correct across
 * reloads. An empty array means nothing is open — the panel is fully editable.
 */
export class UpdateOpenScriptEditorsQuery extends Query<"UpdateOpenScriptEditorsQuery"> {
    public readonly openScripts: OpenScriptEditorRef[];

    constructor(openScripts: OpenScriptEditorRef[]) {
        super("UpdateOpenScriptEditorsQuery");
        this.openScripts = openScripts;
    }
}

/**
 * Who else works on the document: always the full snapshot, an empty one included, since the page
 * keeps the newest and draws it again on every import and every surface it builds. The host sends
 * one after each {@link BpmnFileQuery} it answers and one on every change, an expiry included.
 * Unless `wantsPointer`, nobody can see where the user points and the page sends no
 * {@link EditorPointerMovedCommand}: a pointer moves up to 30 times a second.
 */
export class PeerPresenceQuery extends Query<"PeerPresenceQuery"> {
    public readonly peers: readonly Peer[];

    public readonly wantsPointer: boolean;

    constructor(peers: readonly Peer[], wantsPointer = false) {
        super("PeerPresenceQuery");
        this.peers = peers;
        this.wantsPointer = wantsPointer;
    }
}

/**
 * What the user of a BPMN editor selects, sent on every change: the model's own element ids, a
 * label as its element, an empty list for nothing. The host shares it with the others in the
 * document's room, if it has one, while the editor is shown.
 */
export class EditorSelectionChangedCommand extends Command<"EditorSelectionChangedCommand"> {
    public readonly selection: readonly string[];

    constructor(selection: readonly string[]) {
        super("EditorSelectionChangedCommand");
        this.selection = selection;
    }
}

/**
 * Where the user of a BPMN editor points, in the coordinates of the diagram's root view; `null`
 * once the pointer left the canvas or a sub-process is open. Sent while the newest
 * {@link PeerPresenceQuery} wants it.
 */
export class EditorPointerMovedCommand extends Command<"EditorPointerMovedCommand"> {
    public readonly pointer: CanvasPresence["cursor"];

    constructor(pointer: CanvasPresence["cursor"]) {
        super("EditorPointerMovedCommand");
        this.pointer = pointer;
    }
}

/**
 * Delivers the user's language selection to the webview for live translation.
 */
export class LanguageQuery extends Query<"LanguageQuery"> {
    public readonly locale: string;

    constructor(locale: string) {
        super("LanguageQuery");
        this.locale = locale;
    }
}

/**
 * Pushes the host's maintained activity→code map down to the webview as a flat
 * `key → resolved` lookup so the "Go to implementation" context-pad entry can
 * hide for tasks whose implementation does not exist in the workspace.
 *
 * Keys are built with `implementationStatusKey` (from
 * `@miragon/bpmn-modeler-types`) — `${activityId}::${reference}`,
 * not the bare activity id. Folding the reference into the key makes a reference
 * edit self-invalidating: the new reference produces a key the webview has not
 * seen yet, so the entry shows optimistically until the host's next push lands,
 * instead of briefly reusing the stale resolution of the old reference.
 *
 * A missing key means "unknown" — the webview shows the entry optimistically.
 * Only an explicit `false` hides it. That is what keeps a cold first open
 * flash-free (show, never flash-to-hidden) while still hiding once the host has
 * confirmed there is nothing to navigate to.
 */
export class ImplementationStatusQuery extends Query<"ImplementationStatusQuery"> {
    public readonly resolved: Record<string, boolean>;

    constructor(resolved: Record<string, boolean>) {
        super("ImplementationStatusQuery");
        this.resolved = resolved;
    }
}

/** Resolvable top-level form ids in the current workspace search scope. */
export class FormReferenceStatusQuery extends Query<"FormReferenceStatusQuery"> {
    public readonly formIds: string[];

    constructor(formIds: string[]) {
        super("FormReferenceStatusQuery");
        this.formIds = formIds;
    }
}

/**
 * Answers the {@link SearchWorkspaceDefinitionsCommand} with the same
 * `requestId`. Unlike the other pushes, several searches can be in flight while
 * the user types, so the id pairs each answer with its request. Every request is
 * answered, with {@link failed} set when the host could not search.
 */
export class WorkspaceDefinitionsQuery extends Query<"WorkspaceDefinitionsQuery"> {
    public readonly requestId: number;

    public readonly definitions: WorkspaceDefinition[];

    public readonly failed: boolean;

    constructor(requestId: number, definitions: WorkspaceDefinition[], failed = false) {
        super("WorkspaceDefinitionsQuery");
        this.requestId = requestId;
        this.definitions = definitions;
        this.failed = failed;
    }
}

/**
 * <================================== Queries ===================================
 *
 * =================================== Commands ==================================>
 */
export class GetBpmnFileCommand extends Command<"GetBpmnFileCommand"> {
    constructor() {
        super("GetBpmnFileCommand");
    }
}

export class GetDiagramAsSVGCommand extends Command<"GetDiagramAsSVGCommand"> {
    svg?: string;

    constructor() {
        super("GetDiagramAsSVGCommand");
    }
}

export class GetDmnFileCommand extends Command<"GetDmnFileCommand"> {
    constructor() {
        super("GetDmnFileCommand");
    }
}

export class GetFormFileCommand extends Command<"GetFormFileCommand"> {
    constructor() {
        super("GetFormFileCommand");
    }
}

export class GetElementTemplateFileCommand extends Command<"GetElementTemplateFileCommand"> {
    constructor() {
        super("GetElementTemplateFileCommand");
    }
}

/** Requests the non-persistent input JSON associated with this form editor session. */
export class GetFormInputValuesCommand extends Command<"GetFormInputValuesCommand"> {
    constructor() {
        super("GetFormInputValuesCommand");
    }
}

/** Publishes the form preview's current submit data to its read-only virtual document. */
export class UpdateFormOutputValuesCommand extends Command<"UpdateFormOutputValuesCommand"> {
    public readonly content: string;

    constructor(content: string) {
        super("UpdateFormOutputValuesCommand");
        this.content = content;
    }
}

export class GetElementTemplatesCommand extends Command<"GetElementTemplatesCommand"> {
    constructor() {
        super("GetElementTemplatesCommand");
    }
}

export class GetBpmnPluginsCommand extends Command<"GetBpmnPluginsCommand"> {
    constructor() {
        super("GetBpmnPluginsCommand");
    }
}

/**
 * Sent by the BPMN webview on (re)load to trigger a host lint pass. The host
 * (VS Code, or the bridge on IntelliJ) discovers the nearest `.bpmnlintrc` and
 * answers with {@link BpmnlintInPageQuery} when the webview lints in-page (no
 * config, or one its bundled rules cover), {@link BpmnlintResultsQuery} when the
 * host ran bpmnlint itself, or
 * {@link BpmnLintDisabledQuery} when the user turned linting off.
 */
export class GetBpmnlintConfigCommand extends Command<"GetBpmnlintConfigCommand"> {
    constructor() {
        super("GetBpmnlintConfigCommand");
    }
}

export class GetBpmnModelerSettingCommand extends Command<"GetBpmnModelerSettingCommand"> {
    constructor() {
        super("GetBpmnModelerSettingCommand");
    }
}

export class GetDmnModelerSettingCommand extends Command<"GetDmnModelerSettingCommand"> {
    constructor() {
        super("GetDmnModelerSettingCommand");
    }
}

/**
 * Webview-side trigger used during startup to request the host's current
 * global default for the properties-panel visibility.  The host answers with
 * {@link PropertiesPanelStateQuery}.
 */
export class GetPropertiesPanelStateCommand extends Command<"GetPropertiesPanelStateCommand"> {
    constructor() {
        super("GetPropertiesPanelStateCommand");
    }
}

/**
 * Informs the extension host that the user has toggled the properties panel
 * in this webview.  The host persists the new value as the global default so
 * the next freshly opened BPMN webview picks it up.  Existing, already-open
 * webviews keep their own in-memory state and are intentionally not updated.
 */
export class SetPropertiesPanelStateCommand extends Command<"SetPropertiesPanelStateCommand"> {
    public readonly visible: boolean;

    constructor(visible: boolean) {
        super("SetPropertiesPanelStateCommand");
        this.visible = visible;
    }
}

/**
 * Sent by the BPMN webview when the user toggles linting from inside the canvas
 * — the switch on the lint chip. VS Code persists the choice to the
 * `miragon.bpmnModeler.linting.enabled` User setting (the single source of
 * truth), which re-lints and pushes the new state back down, so the webview
 * never flips its own overlays optimistically. IntelliJ stores the choice per
 * user as well and pushes it to the bridge in its settings snapshot.
 */
export class SetLintingEnabledCommand extends Command<"SetLintingEnabledCommand"> {
    public readonly enabled: boolean;

    constructor(enabled: boolean) {
        super("SetLintingEnabledCommand");
        this.enabled = enabled;
    }
}

/**
 * Sent by the BPMN webview after every **in-page** lint pass so the host can
 * feed its own chrome — the VS Code Problems panel and status bar — from results
 * the webview computed. Fired whenever the host activated in-page linting via
 * {@link BpmnlintInPageQuery}, in either tier: the payload-free zero-config
 * default or the covered workspace-config in-page run. An escalated workspace
 * session lints host-side instead and never receives this. `unresolved` carries
 * the rules the browser resolver could not honour (informational for the default
 * tier; the escalation trigger for the covered workspace tier — a non-empty list
 * flips the session to the Node linter). Hosts without a Problems surface (the
 * IntelliJ
 * bridge) accept it and update whatever chrome they have.
 *
 * `configToken` echoes the token the driving {@link BpmnlintInPageQuery} carried
 * (absent for the payload-free default tier) so the host can pair a run with the
 * config version it linted and drop a stale run against a superseded config.
 */
export class UpdateLintResultsCommand extends Command<"UpdateLintResultsCommand"> {
    public readonly results: LintResults;

    public readonly unresolved: readonly string[];

    public readonly configToken?: string;

    constructor(results: LintResults, unresolved: readonly string[], configToken?: string) {
        super("UpdateLintResultsCommand");
        this.results = results;
        this.unresolved = unresolved;
        this.configToken = configToken;
    }
}

/**
 * Asks the host to read the system clipboard for an element paste, which the
 * webview's sandbox cannot do itself. The host always answers with a
 * {@link ClipboardQuery}.
 */
export class GetClipboardCommand extends Command<"GetClipboardCommand"> {
    constructor() {
        super("GetClipboardCommand");
    }
}

/**
 * Sent by the BPMN webview when the user clicks the "Navigate to referenced
 * model" context-pad entry for a Call Activity, Business Rule Task, or User
 * Task. The host searches the workspace for `.bpmn`, `.dmn`, or `.form` files
 * declaring the requested id and either opens the unique
 * match, shows a QuickPick when several files match, or shows an info
 * notification when no match is found.
 */
export class NavigateToReferencedModelCommand extends Command<"NavigateToReferencedModelCommand"> {
    public readonly referenceId: string;

    public readonly referenceKind: ReferenceKind;

    public readonly referenceNamespace?: string;

    constructor(referenceId: string, referenceKind: ReferenceKind, referenceNamespace?: string) {
        super("NavigateToReferencedModelCommand");
        this.referenceId = referenceId;
        this.referenceKind = referenceKind;
        this.referenceNamespace = referenceNamespace;
    }
}

/** Requests the resolvable Camunda Form ids for context-pad visibility. */
export class GetFormReferenceStatusCommand extends Command<"GetFormReferenceStatusCommand"> {
    constructor() {
        super("GetFormReferenceStatusCommand");
    }
}

export class GetFormPreviewCommand extends Command<"GetFormPreviewCommand"> {
    constructor(
        public requestId: number,
        public formId: string,
        public automatic = false,
    ) {
        super("GetFormPreviewCommand");
    }
}

export class FormPreviewQuery extends Query<"FormPreviewQuery"> {
    constructor(
        public requestId: number,
        public result: FormPreviewResult,
    ) {
        super("FormPreviewQuery");
    }
}

/**
 * Searches the other `.bpmn` files of the workspace for definitions of
 * {@link kind} whose name or code contains {@link text}. The host answers with a
 * {@link WorkspaceDefinitionsQuery} carrying the same {@link requestId}.
 */
export class SearchWorkspaceDefinitionsCommand extends Command<"SearchWorkspaceDefinitionsCommand"> {
    public readonly requestId: number;

    public readonly kind: DefinitionKind;

    public readonly text: string;

    constructor(requestId: number, kind: DefinitionKind, text: string) {
        super("SearchWorkspaceDefinitionsCommand");
        this.requestId = requestId;
        this.kind = kind;
        this.text = text;
    }
}

/**
 * Sent by the BPMN webview when the user clicks "Go to implementation" on a
 * service / send / business-rule task that carries a Camunda implementation
 * reference. The host resolves the {@link reference} according to {@link kind}
 * and opens the unique source file, shows a QuickPick on multiple matches, or
 * an info notification when nothing resolves.
 *
 * Only the reference string and its kind cross the boundary — workspace file
 * paths never leave the host. Resolution happens on click, on demand.
 */
export class NavigateToImplementationCommand extends Command<"NavigateToImplementationCommand"> {
    public readonly reference: string;

    public readonly kind: ImplementationKind;

    constructor(reference: string, kind: ImplementationKind) {
        super("NavigateToImplementationCommand");
        this.reference = reference;
        this.kind = kind;
    }
}

/**
 * Sent by the BPMN webview whenever the diagram's set of task implementation
 * references may have changed (on import and after edits, debounced). Carries
 * the full current list so the host can diff it against the activity→code map
 * it already holds and do filesystem work only for the delta.
 *
 * This is intentionally a cheap list of id/kind/reference strings, never
 * resolved paths — resolution is the host's job and stays on the host.
 */
export class SyncActivitiesCommand extends Command<"SyncActivitiesCommand"> {
    public readonly entries: ImplementationEntry[];

    constructor(entries: ImplementationEntry[]) {
        super("SyncActivitiesCommand");
        this.entries = entries;
    }
}

export class SetClipboardCommand extends Command<"SetClipboardCommand"> {
    public readonly text: string;

    constructor(text: string) {
        super("SetClipboardCommand");
        this.text = text;
    }
}

/**
 * Asks the host to read the system clipboard for a text paste into a label or
 * properties-panel field. The host always answers with a
 * {@link TextClipboardQuery}.
 */
export class GetTextClipboardCommand extends Command<"GetTextClipboardCommand"> {
    constructor() {
        super("GetTextClipboardCommand");
    }
}

export class SetTextClipboardCommand extends Command<"SetTextClipboardCommand"> {
    public readonly text: string;

    constructor(text: string) {
        super("SetTextClipboardCommand");
        this.text = text;
    }
}

/**
 * Sent by the BPMN webview when the user activates "Edit Script" on a
 * scriptable element (script task, execution listener, or task listener).
 *
 * The host opens the inline script in an editor tab (backed by a real file
 * under the config folder's `tmp/scripting/` directory) and
 * streams edits back via {@link UpdateScriptContentQuery}. {@link kind} and
 * {@link listenerIndex} together address which script's content is being
 * edited so the host can supply the correct type stubs and the webview can
 * route updates back to the right moddle property.
 *
 * For listener kinds, {@link eventName} (e.g. `"start"`, `"create"`) is the
 * listener's `event` attribute and is surfaced in the editor tab title.
 *
 * {@link variables} seeds the host's process-variable model so completion is
 * accurate from the first keystroke; it is an optional trailing parameter so
 * older webview/host pairs that don't send it stay compatible.
 */
export class OpenScriptEditorCommand extends Command<"OpenScriptEditorCommand"> {
    public readonly elementId: string;

    public readonly kind: ScriptKind;

    public readonly listenerIndex: number | undefined;

    public readonly eventName: string | undefined;

    public readonly scriptFormat: string;

    public readonly content: string;

    public readonly variables: VariableDef[];

    constructor(
        elementId: string,
        kind: ScriptKind,
        listenerIndex: number | undefined,
        eventName: string | undefined,
        scriptFormat: string,
        content: string,
        variables: VariableDef[] = [],
    ) {
        super("OpenScriptEditorCommand");
        this.elementId = elementId;
        this.kind = kind;
        this.listenerIndex = listenerIndex;
        this.eventName = eventName;
        this.scriptFormat = scriptFormat;
        this.content = content;
        this.variables = variables;
    }
}

/**
 * Host → webview: asks the active BPMN editor for every `bpmn:ScriptTask` that
 * carries an inline script, so the "Generate Script Files for Script Tasks"
 * command can materialise them all at once. Carries no payload — the webview
 * owns the element scan and replies with a single {@link OpenScriptEditorsCommand}.
 */
export class OpenAllScriptTasksQuery extends Query<"OpenAllScriptTasksQuery"> {
    constructor() {
        super("OpenAllScriptTasksQuery");
    }
}

/**
 * Host → webview: rearrange the diagram left to right and reroute its
 * connections. Carries no payload; the webview owns the layout and replies with
 * a {@link DiagramFormattedCommand} whether it succeeded or not.
 */
export class FormatDiagramQuery extends Query<"FormatDiagramQuery"> {
    constructor() {
        super("FormatDiagramQuery");
    }
}

/**
 * Webview → host: the outcome of a format attempt.
 *
 * Always sent — a refusal is as much a result as a success, and the host has no
 * other way to learn of one. `diagnostics` carries the engine's non-fatal
 * remarks, which belong in the log rather than in a notification: they are
 * common and rarely actionable.
 */
export class DiagramFormattedCommand extends Command<"DiagramFormattedCommand"> {
    constructor(
        public readonly status: LayoutStatus,
        public readonly diagnostics: LayoutDiagnostic[],
        public readonly code?: LayoutErrorCode,
        public readonly message?: string,
    ) {
        super("DiagramFormattedCommand");
    }
}

/**
 * Host → webview: with `apply` false, report what a cleanup would remove; with
 * `apply` true, remove it.
 *
 * The two-step shape is the point: removal changes the model, so the user
 * confirms the report first. The webview recomputes on apply rather than acting
 * on the ids it reported, because the user may have edited in between.
 */
export class CleanupDiagramQuery extends Query<"CleanupDiagramQuery"> {
    constructor(public readonly apply: boolean) {
        super("CleanupDiagramQuery");
    }
}

/**
 * Webview → host: how a cleanup ended, and whether it was the apply leg.
 *
 * `applied` stays alongside {@link CleanupOutcome.status} because it says which
 * request this answers: a failed apply and a failed report are the same status
 * but must not lead to the same prompt.
 */
export class CleanupReportCommand extends Command<"CleanupReportCommand"> {
    constructor(
        public readonly outcome: CleanupOutcome,
        public readonly applied: boolean,
    ) {
        super("CleanupReportCommand");
    }
}

/**
 * Host → webview: the options the document's lint config gives the rule
 * `@miragon/rules/element-id-naming`, so IDs generated from names follow it.
 * Empty options mean the rule's Miragon defaults. Sent whenever the lint
 * config is read and the options changed.
 */
export class ElementIdConventionQuery extends Query<"ElementIdConventionQuery"> {
    constructor(public readonly options: ElementIdConventionOptions) {
        super("ElementIdConventionQuery");
    }
}

/**
 * Host → webview: list the rows of the review of IDs generated from names for
 * the host's own panel, and post them again after every diagram change until
 * the review closes. A surface that cannot change IDs, such as View mode,
 * answers `unsupported`.
 * `null` asks for the rows the review starts with, processes unchecked.
 * Answered with an {@link ElementIdProposalsCommand}.
 */
export class ElementIdProposalsQuery extends Query<"ElementIdProposalsQuery"> {
    constructor(public readonly unchecked: readonly string[] | null) {
        super("ElementIdProposalsQuery");
    }
}

/**
 * Webview → host: the review's rows; `unsupported` from a surface that cannot
 * change IDs, such as View mode.
 */
export class ElementIdProposalsCommand extends Command<"ElementIdProposalsCommand"> {
    constructor(
        public readonly status: ElementIdProposalsStatus,
        public readonly rows: readonly ElementIdRow[],
    ) {
        super("ElementIdProposalsCommand");
    }
}

/** Host → webview: rename the rows the host's panel left checked, in one undo step. */
export class ApplyElementIdsQuery extends Query<"ApplyElementIdsQuery"> {
    constructor(public readonly unchecked: readonly string[]) {
        super("ApplyElementIdsQuery");
    }
}

/** Webview → host: {@link ApplyElementIdsQuery} renamed the IDs; the review is over. */
export class ElementIdsAppliedCommand extends Command<"ElementIdsAppliedCommand"> {
    constructor() {
        super("ElementIdsAppliedCommand");
    }
}

/** Host → webview: the host's panel closed, so the rows stop coming. */
export class CloseElementIdReviewQuery extends Query<"CloseElementIdReviewQuery"> {
    constructor() {
        super("CloseElementIdReviewQuery");
    }
}

/** Webview → host: the ID field's "Review all IDs…" asks for the host's own review. */
export class OpenElementIdReviewCommand extends Command<"OpenElementIdReviewCommand"> {
    constructor() {
        super("OpenElementIdReviewCommand");
    }
}

/**
 * Webview → host: the batch reply to {@link OpenAllScriptTasksQuery}, carrying
 * every inline script task in the diagram plus one shared process-variable model.
 *
 * A single bulk reply (rather than the webview re-firing N
 * {@link OpenScriptEditorCommand}s) lets the host materialise the script files
 * sequentially with a `for … await` loop: {@link ModelerEditorController}
 * dispatches incoming messages concurrently, so N separate commands would stack
 * the per-script format quick-picks. The command only writes files to disk — no
 * tabs are opened; live sync begins when the user opens a generated file.
 * {@link variables} is sent once because it is identical for every script in the
 * same diagram.
 */
export class OpenScriptEditorsCommand extends Command<"OpenScriptEditorsCommand"> {
    public readonly scripts: ScriptTaskScript[];

    public readonly variables: VariableDef[];

    constructor(scripts: ScriptTaskScript[], variables: VariableDef[] = []) {
        super("OpenScriptEditorsCommand");
        this.scripts = scripts;
        this.variables = variables;
    }
}

/**
 * Sent by the BPMN webview when a script's content changed in the *model*
 * while a host editor tab owns it — canvas undo/redo or an external document
 * reload rewrites the moddle property underneath the tab. The host overwrites
 * the open buffer with {@link content} so the tab reflects what the user asked
 * for (single-writer: the model side wins for non-keystroke mutations).
 *
 * `content === undefined` means the element or its script no longer exists
 * (deletion, element replace): the host closes the tab and deletes the file.
 *
 * The webview only posts on a real difference against the last content it
 * applied or received for that script, so keystrokes the tab itself streamed
 * in via {@link UpdateScriptContentQuery} never echo back.
 *
 * `documentRevision` is the host document revision the page's model stood on
 * when it saw the change: the one an import brings, or the imported one for a
 * change made in the page. The host ignores a report made on a text older
 * than the newest one it knows holds the tab's script, and one of that
 * script. A page that counts no revisions sends none, and the report counts
 * as a change.
 */
export class UpdateScriptSourceCommand extends Command<"UpdateScriptSourceCommand"> {
    public readonly elementId: string;

    public readonly kind: ScriptKind;

    public readonly listenerIndex: number | undefined;

    public readonly content: string | undefined;

    public readonly documentRevision?: number;

    constructor(
        elementId: string,
        kind: ScriptKind,
        listenerIndex: number | undefined,
        content: string | undefined,
        documentRevision?: number,
    ) {
        super("UpdateScriptSourceCommand");
        this.elementId = elementId;
        this.kind = kind;
        this.listenerIndex = listenerIndex;
        this.content = content;
        if (documentRevision !== undefined) this.documentRevision = documentRevision;
    }
}

/**
 * Sent by the BPMN webview whenever the process-variable model changes (debounced
 * + change-gated on the webview side) so open script editors get live variable
 * completion without reopening. Carries the full re-extracted model — the host
 * replaces, never merges.
 */
export class UpdateScriptVariablesCommand extends Command<"UpdateScriptVariablesCommand"> {
    public readonly variables: VariableDef[];

    constructor(variables: VariableDef[]) {
        super("UpdateScriptVariablesCommand");
        this.variables = variables;
    }
}

// <================================== Commands ===================================

// =================================== Deployment ==================================>

/**
 * Discriminant values for supported authentication types.
 */
export const AUTH_TYPE_PAYLOADS = ["none", "basic", "oauth2"] as const;

export type AuthTypePayload = (typeof AUTH_TYPE_PAYLOADS)[number];

/**
 * Serialisable auth configuration exchanged between extension host and webview.
 */
export interface AuthConfigPayload {
    readonly authType: AuthTypePayload;
    readonly username?: string;
    readonly password?: string;
    readonly clientId?: string;
    readonly clientSecret?: string;
    readonly tokenEndpoint?: string;
    readonly audience?: string;
}

/**
 * Shared payload shape used in deploy commands and queries.
 */
export interface DeploymentConfigPayload {
    readonly deploymentName: string;
    readonly tenantId: string;
    readonly endpoint: string;
    readonly engine: Engine;
    readonly mainFilePath: string;
    readonly additionalFilePaths: string[];
    readonly auth: AuthConfigPayload;
    /** Active deployment target, or `""` for ad-hoc mode (legacy persistence). */
    readonly targetName: string;
    /** Full-URL override for the deploy call; convention path used when absent. */
    readonly deployUrl?: string;
}

/**
 * Non-secret projection of a deployment target for the sidebar. Credentials
 * live in the host secret store and never travel over the protocol.
 */
export interface DeploymentTargetPayload {
    readonly name: string;
    readonly engine: Engine;
    readonly endpoint: string;
    readonly tenantId: string;
    readonly authType: AuthTypePayload;
    readonly tokenEndpoint?: string;
    readonly audience?: string;
    readonly deployUrl?: string;
    readonly startInstanceUrl?: string;
}

/**
 * An engine's routes without overrides: `<endpoint>` stands for the endpoint
 * and `{processDefinitionKey}` for the key.
 */
export interface EngineRoutesPayload {
    readonly deployUrl: string;
    readonly startInstanceUrl: string;
}

/**
 * Pre-populated defaults sent from the extension host to the deployment form.
 */
export interface DeploymentFormDefaults {
    readonly deploymentName: string;
    readonly tenantId: string;
    readonly endpoint: string;
    readonly engine: Engine;
    readonly authType: AuthTypePayload;
    readonly tokenEndpoint?: string;
    readonly audience?: string;
    /** The routes the core sends a request to without an override, per engine. */
    readonly conventionalRoutes: Readonly<Record<Engine, EngineRoutesPayload>>;
}

// --- Webview → Extension commands ---

/**
 * Sent by the deployment webview on load to request pre-populated form defaults.
 */
export class RequestFormDefaultsCommand extends Command<"RequestFormDefaultsCommand"> {
    constructor() {
        super("RequestFormDefaultsCommand");
    }
}

/**
 * Sent by the deployment webview when the user clicks Deploy.
 */
export class DeployCommand extends Command<"DeployCommand"> {
    public readonly config: DeploymentConfigPayload;

    constructor(config: DeploymentConfigPayload) {
        super("DeployCommand");
        this.config = config;
    }
}

/**
 * Sent by the deployment webview when the user clicks the + button for additional files.
 */
export class RequestAdditionalFilesCommand extends Command<"RequestAdditionalFilesCommand"> {
    constructor() {
        super("RequestAdditionalFilesCommand");
    }
}

/**
 * Sent by the deployment webview to request previously stored credentials.
 * `targetName` scopes the lookup to a saved target; `""`/absent = ad-hoc mode.
 */
export class RequestStoredCredentialsCommand extends Command<"RequestStoredCredentialsCommand"> {
    public readonly targetName: string;

    constructor(
        targetName = "",
        public readonly requestId = 0,
    ) {
        super("RequestStoredCredentialsCommand");
        this.targetName = targetName;
    }
}

/**
 * Sent by the deployment webview when the user picks a target in the select.
 * `name` is `""` for the ad-hoc "(none — use form values)" entry.
 */
export class SelectTargetCommand extends Command<"SelectTargetCommand"> {
    public readonly name: string;

    constructor(name: string) {
        super("SelectTargetCommand");
        this.name = name;
    }
}

/**
 * Sent by the deployment webview to persist a target. `previousName` marks a
 * rename so the host can drop the old entry and migrate its secret slot.
 */
export class SaveTargetCommand extends Command<"SaveTargetCommand"> {
    public readonly target: DeploymentTargetPayload;

    public readonly auth: AuthConfigPayload;

    public readonly previousName?: string;

    constructor(target: DeploymentTargetPayload, auth: AuthConfigPayload, previousName?: string) {
        super("SaveTargetCommand");
        this.target = target;
        this.auth = auth;
        this.previousName = previousName;
    }
}

/**
 * Sent by the deployment webview to create a target from the entered form data.
 * A name that already exists is rejected; unlike {@link SaveTargetCommand} it
 * never overwrites.
 */
export class CreateTargetCommand extends Command<"CreateTargetCommand"> {
    public readonly target: DeploymentTargetPayload;

    public readonly auth: AuthConfigPayload;

    constructor(target: DeploymentTargetPayload, auth: AuthConfigPayload) {
        super("CreateTargetCommand");
        this.target = target;
        this.auth = auth;
    }
}

/**
 * Sent by the deployment webview to delete a saved target by name.
 */
export class DeleteTargetCommand extends Command<"DeleteTargetCommand"> {
    public readonly name: string;

    constructor(name: string) {
        super("DeleteTargetCommand");
        this.name = name;
    }
}

/**
 * Sent by the deployment webview to open `deployment-targets.json` in the host
 * editor for direct editing. The host creates an empty file first if none exists.
 */
export class OpenTargetsFileCommand extends Command<"OpenTargetsFileCommand"> {
    constructor() {
        super("OpenTargetsFileCommand");
    }
}

// --- Extension → Webview queries ---

/**
 * Sent by the extension host to pre-populate the deployment form.
 */
export class FormDefaultsQuery extends Query<"FormDefaultsQuery"> {
    public readonly defaults: DeploymentFormDefaults;

    constructor(defaults: DeploymentFormDefaults) {
        super("FormDefaultsQuery");
        this.defaults = defaults;
    }
}

/**
 * Sent by the extension host after a deployment attempt completes.
 */
export class DeploymentResultQuery extends Query<"DeploymentResultQuery"> {
    public readonly success: boolean;

    public readonly message: string;

    public readonly deploymentId: string | undefined;

    /** The user cancelled a prompt before anything was sent; the form shows no result. */
    public readonly cancelled: boolean;

    constructor(success: boolean, message: string, deploymentId?: string, cancelled = false) {
        super("DeploymentResultQuery");
        this.success = success;
        this.message = message;
        this.deploymentId = deploymentId;
        this.cancelled = cancelled;
    }
}

/**
 * Sent by the extension host with previously stored credentials.
 */
export class StoredCredentialsQuery extends Query<"StoredCredentialsQuery"> {
    public readonly auth: AuthConfigPayload;

    constructor(
        auth: AuthConfigPayload,
        public readonly targetName = "",
        public readonly requestId = 0,
    ) {
        super("StoredCredentialsQuery");
        this.auth = auth;
    }
}

/**
 * Sent by the extension host with the paths selected via QuickPick.
 */
export class AdditionalFilesQuery extends Query<"AdditionalFilesQuery"> {
    public readonly filePaths: string[];

    constructor(filePaths: string[]) {
        super("AdditionalFilesQuery");
        this.filePaths = filePaths;
    }
}

/**
 * Sent by the extension host with the saved targets and the active target name
 * so the sidebar select can render and pre-select. `activeTargetName` is `""`
 * for ad-hoc mode.
 */
export class DeploymentTargetsQuery extends Query<"DeploymentTargetsQuery"> {
    public readonly targets: readonly DeploymentTargetPayload[];

    public readonly activeTargetName: string;

    constructor(
        targets: readonly DeploymentTargetPayload[],
        activeTargetName: string,
        public readonly documentDir?: string,
    ) {
        super("DeploymentTargetsQuery");
        this.targets = targets;
        this.activeTargetName = activeTargetName;
    }
}

/**
 * Sent by the extension host after a save/delete target attempt completes.
 */
export class TargetSavedQuery extends Query<"TargetSavedQuery"> {
    public readonly success: boolean;

    public readonly message: string;

    constructor(success: boolean, message: string) {
        super("TargetSavedQuery");
        this.success = success;
        this.message = message;
    }
}

// <================================== Deployment ===================================

// =================================== Start Instance ==================================>

/**
 * Serialisable start-instance configuration exchanged between extension host and webview.
 */
export interface StartInstanceConfigPayload {
    readonly processDefinitionKey: string;
    readonly endpoint: string;
    readonly engine: Engine;
    readonly auth: AuthConfigPayload;
    readonly payloadFilePath: string;
    /** Active deployment target, or `""` for ad-hoc mode (legacy persistence). */
    readonly targetName: string;
    /** Full-URL override with `{processDefinitionKey}` substituted before the call. */
    readonly startInstanceUrl?: string;
}

// --- Webview → Extension commands ---

/**
 * Sent by the webview when the user clicks Start Instance.
 */
export class StartInstanceCommand extends Command<"StartInstanceCommand"> {
    public readonly config: StartInstanceConfigPayload;

    constructor(config: StartInstanceConfigPayload) {
        super("StartInstanceCommand");
        this.config = config;
    }
}

/**
 * Sent by the webview to request payload file discovery and QuickPick selection.
 */
export class RequestPayloadFilesCommand extends Command<"RequestPayloadFilesCommand"> {
    constructor() {
        super("RequestPayloadFilesCommand");
    }
}

// --- Extension → Webview queries ---

/**
 * Sent by the extension host after a start-instance attempt completes.
 */
export class StartInstanceResultQuery extends Query<"StartInstanceResultQuery"> {
    public readonly success: boolean;

    public readonly message: string;

    public readonly processInstanceId: string | undefined;

    /** The user cancelled a prompt before anything was sent; the form shows no result. */
    public readonly cancelled: boolean;

    constructor(success: boolean, message: string, processInstanceId?: string, cancelled = false) {
        super("StartInstanceResultQuery");
        this.success = success;
        this.message = message;
        this.processInstanceId = processInstanceId;
        this.cancelled = cancelled;
    }
}

/**
 * Sent by the extension host with the single payload file selected via QuickPick.
 */
export class SelectedPayloadFileQuery extends Query<"SelectedPayloadFileQuery"> {
    public readonly filePath: string;

    public readonly label: string;

    constructor(filePath: string, label: string) {
        super("SelectedPayloadFileQuery");
        this.filePath = filePath;
        this.label = label;
    }
}

/**
 * Sent by the extension host with the process definition key extracted from BPMN.
 */
export class ProcessDefinitionKeyQuery extends Query<"ProcessDefinitionKeyQuery"> {
    public readonly processDefinitionKey: string;

    constructor(processDefinitionKey: string) {
        super("ProcessDefinitionKeyQuery");
        this.processDefinitionKey = processDefinitionKey;
    }
}

// <================================== Start Instance ===================================

// =================================== BPMN Diff ==================================>

/**
 * Sent from the extension host to each webview pane once a diff pair is armed
 * and `bpmn-js-differ` has produced its result.  Each side receives only the
 * element ids relevant to its canvas (e.g. `_removed` ids on the `before`
 * side only; `_added` on `after` only; `_changed` and `_layoutChanged` on
 * both because the elements exist in both versions).  So a side's `added` and
 * `removed` together are exactly the changes only its version has.
 */
export class ApplyDiffHighlightsQuery extends Query<"ApplyDiffHighlightsQuery"> {
    public readonly side: DiffSide;

    public readonly added: readonly string[];

    public readonly removed: readonly string[];

    public readonly changed: readonly string[];

    public readonly layoutChanged: readonly string[];

    public readonly counts: DiffCounts;

    /**
     * Pre-merged, sequence-flow-ordered list of all ids the stepper should
     * cycle through (start event → end event order, with removed elements
     * anchored next to surviving neighbours).  Both panes receive the same
     * array so Next/Prev keeps the two cursors in lockstep.
     */
    public readonly navigationOrder: readonly string[];

    /**
     * How the diff was opened.  Drives origin-specific legend affordances:
     * compare-files panes show a filename label and a swap button; SCM panes
     * show neither because VS Code already carries that information on the
     * tab title.
     */
    public readonly origin: DiffOrigin;

    /**
     * Basename of this pane's document URI, rendered on the legend when
     * {@link origin} is `compare-files`.  Always sent (even for `scm` origin)
     * so the message shape stays uniform; the webview decides whether to
     * display it based on {@link origin}.
     */
    public readonly paneFilename: string;

    /**
     * The version of its file this pane shows, as Git names it (`Working Tree`,
     * `Index`, a ref or a commit); absent where the host tells none. The pane
     * decides by {@link origin} whether its label shows it.
     */
    public readonly paneVersion?: string;

    /**
     * Whether the host opens an element's XML changes, so the pane offers
     * {@link ShowElementXmlChangesCommand} on an element's context pad.
     */
    public readonly elementXmlChanges: boolean;

    /**
     * Set on a built merge result compared with one side: the side, and the
     * side {@link SwitchMergeComparisonCommand} compares it with instead.
     */
    public readonly comparison?: MergeResultComparison;

    constructor(
        side: DiffSide,
        added: readonly string[],
        removed: readonly string[],
        changed: readonly string[],
        layoutChanged: readonly string[],
        counts: DiffCounts,
        navigationOrder: readonly string[],
        origin: DiffOrigin,
        paneFilename: string,
        { elementXmlChanges = false, comparison, paneVersion }: DiffHighlightsOptions = {},
    ) {
        super("ApplyDiffHighlightsQuery");
        this.side = side;
        this.added = added;
        this.removed = removed;
        this.changed = changed;
        this.layoutChanged = layoutChanged;
        this.counts = counts;
        this.navigationOrder = navigationOrder;
        this.origin = origin;
        this.paneFilename = paneFilename;
        this.elementXmlChanges = elementXmlChanges;
        if (comparison !== undefined) this.comparison = comparison;
        if (paneVersion !== undefined) this.paneVersion = paneVersion;
    }
}

/** What {@link ApplyDiffHighlightsQuery} carries only for some diffs. */
export interface DiffHighlightsOptions {
    readonly elementXmlChanges?: boolean;
    readonly comparison?: MergeResultComparison | undefined;
    readonly paneVersion?: string | undefined;
}

/** Which side a built merge result is compared with, and which side its switch opens. */
export interface MergeResultComparison {
    readonly against: MergeSide;
    /** Absent once the merge view closed: its stages are gone, so the comparison stays as it is. */
    readonly switchTo?: MergeSide;
}

/**
 * Sent from the host to a pane to apply the partner pane's viewport.  The
 * receiving pane must suppress its next outgoing `ViewportChangedCommand` to
 * avoid a feedback loop.
 */
export class SyncViewportQuery extends Query<"SyncViewportQuery"> {
    public readonly viewport: Viewport;

    constructor(viewport: Viewport) {
        super("SyncViewportQuery");
        this.viewport = viewport;
    }
}

/**
 * Sent from a viewer pane after a user-initiated pan or zoom.  The host
 * forwards the viewport to the partner pane via {@link SyncViewportQuery}.
 */
export class ViewportChangedCommand extends Command<"ViewportChangedCommand"> {
    public readonly viewport: Viewport;

    constructor(viewport: Viewport) {
        super("ViewportChangedCommand");
        this.viewport = viewport;
    }
}

/**
 * The cursor index of a stepper that is on no change: a pane posts it on Show
 * all, and its partner then shows its whole diagram too.
 */
export const SHOW_ALL_CURSOR = -1;

/**
 * The `elementId` of {@link DiffSelectionChangedCommand} and
 * {@link SyncDiffSelectionQuery} for no single selection: an empty selection or
 * several elements.
 */
export const NO_DIFF_SELECTION = "";

/**
 * Sent from a viewer pane after the user advances the diff stepper.  The host
 * forwards the new cursor index to the partner pane via {@link SyncCursorQuery}
 * so both panes' steppers stay in lockstep.  The index refers to a position in
 * the shared `navigationOrder` array carried on {@link ApplyDiffHighlightsQuery},
 * or is {@link SHOW_ALL_CURSOR} after Show all.
 */
export class CursorChangedCommand extends Command<"CursorChangedCommand"> {
    public readonly index: number;

    constructor(index: number) {
        super("CursorChangedCommand");
        this.index = index;
    }
}

/**
 * Sent from the host to a pane to apply the partner pane's stepper cursor.
 * The receiving pane focuses (or anchors) the element at the given index in
 * its local `navigationOrder`, or shows its whole diagram for
 * {@link SHOW_ALL_CURSOR}, and must NOT re-emit `CursorChangedCommand`,
 * otherwise the two panes would ping-pong indefinitely.
 */
export class SyncCursorQuery extends Query<"SyncCursorQuery"> {
    public readonly index: number;

    constructor(index: number) {
        super("SyncCursorQuery");
        this.index = index;
    }
}

/**
 * Sent from a BPMN diff pane when the user enters another plane, such as a
 * collapsed subprocess's. `planeId` is the id of the subprocess the plane
 * shows, or empty for the plane the pane opened on. The host forwards it to
 * the partner pane via
 * {@link SyncDiffPlaneQuery}.
 */
export class DiffPlaneChangedCommand extends Command<"DiffPlaneChangedCommand"> {
    public readonly planeId: string;

    constructor(planeId: string) {
        super("DiffPlaneChangedCommand");
        this.planeId = planeId;
    }
}

/**
 * Sent from the host to a BPMN diff pane to enter the plane its partner
 * entered. The pane must not re-emit {@link DiffPlaneChangedCommand} for it.
 */
export class SyncDiffPlaneQuery extends Query<"SyncDiffPlaneQuery"> {
    public readonly planeId: string;

    constructor(planeId: string) {
        super("SyncDiffPlaneQuery");
        this.planeId = planeId;
    }
}

/**
 * Sent from a viewer pane once it has finished importing the initial XML
 * diagram.  The host tracks this per pane to know when a diff pair is armed
 * (both panes ready) and it can safely post {@link ApplyDiffHighlightsQuery}.
 */
export class DiffReadyCommand extends Command<"DiffReadyCommand"> {
    constructor() {
        super("DiffReadyCommand");
    }
}

/**
 * Sent from a compare-files viewer pane when the user clicks the swap button
 * on the legend.  The host looks up the session from the sending pane's URI,
 * verifies the origin is `compare-files`, and reopens the diff with the two
 * URIs swapped.  SCM panes never emit this — the button is hidden there.
 */
export class SwapCompareSidesCommand extends Command<"SwapCompareSidesCommand"> {
    constructor() {
        super("SwapCompareSidesCommand");
    }
}

/**
 * Sent from a BPMN diff pane when the user picks "Show XML changes" on an
 * element's context pad. The host shows that element's XML from both versions
 * in a text diff.
 */
export class ShowElementXmlChangesCommand extends Command<"ShowElementXmlChangesCommand"> {
    public readonly elementId: string;

    constructor(elementId = "") {
        super("ShowElementXmlChangesCommand");
        this.elementId = elementId;
    }
}

/**
 * Sent from a BPMN diff pane whenever the user changes the selection:
 * `elementId` names the one selected element, or is {@link NO_DIFF_SELECTION}
 * when the selection is empty or holds several elements. The host mirrors it to
 * the partner pane via {@link SyncDiffSelectionQuery} and moves an open element
 * XML diff to a named element; {@link NO_DIFF_SELECTION} leaves that diff on its
 * element.
 */
export class DiffSelectionChangedCommand extends Command<"DiffSelectionChangedCommand"> {
    public readonly elementId: string;

    constructor(elementId = NO_DIFF_SELECTION) {
        super("DiffSelectionChangedCommand");
        this.elementId = elementId;
    }
}

/**
 * Sent from the host to a BPMN diff pane to select the element its partner
 * selected; {@link NO_DIFF_SELECTION}, or an element the pane does not show,
 * clears its selection. The pane must NOT re-emit
 * {@link DiffSelectionChangedCommand}.
 */
export class SyncDiffSelectionQuery extends Query<"SyncDiffSelectionQuery"> {
    public readonly elementId: string;

    constructor(elementId = NO_DIFF_SELECTION) {
        super("SyncDiffSelectionQuery");
        this.elementId = elementId;
    }
}

// <================================== BPMN Diff ===================================
