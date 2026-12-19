package io.miragon.intellij.bpmn

import com.intellij.openapi.Disposable
import com.intellij.openapi.components.Service
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.fileEditor.FileEditorManagerEvent
import com.intellij.openapi.fileEditor.FileEditorManagerListener
import com.intellij.openapi.project.Project
import com.intellij.openapi.vfs.VirtualFile
import io.miragon.intellij.bpmn.bridge.BridgeDeps
import io.miragon.intellij.bpmn.bridge.BridgeErrorNotifier
import io.miragon.intellij.bpmn.bridge.BridgeRouters
import io.miragon.intellij.bpmn.bridge.DefaultBridgeProcessLauncher
import io.miragon.intellij.bpmn.bridge.ProcessSupervisor
import io.miragon.intellij.bpmn.bridge.ReplicatedStateKind
import io.miragon.intellij.bpmn.bridge.RpcChannel
import io.miragon.intellij.bpmn.bridge.RpcHandlerRegistry
import io.miragon.intellij.bpmn.bridge.orderedCredentialStoreExecutor

/**
 * Supervises the out-of-process modeler core and bridges it to the IntelliJ host
 * over bidirectional, newline-delimited JSON-RPC (see the TS `Rpc` peer).
 *
 * This class is *pure transport plus port adapters* — it owns no modeling logic.
 * The unmodified TypeScript core (`BpmnModelerService` et al.), shipped as a
 * Node-free Bun binary, runs in the subprocess. Host responsibilities are only:
 *  - forward webview messages into the core (`webview/message`);
 *  - push core→webview messages into the right JCEF browser (`editor/postMessage`);
 *  - satisfy the document port (`document/write` / `document/save`) against the
 *    real IntelliJ `Document`;
 *  - render the core's `NotifierPort` and status-bar ports as IntelliJ UI, and
 *    its pickers (`picker/show`) as a native `JBPopup` chooser, or a checkbox
 *    dialog for several picks.
 *
 * **Role.** This service is the composition root + façade. It wires the bridge
 * collaborators in `io.miragon.intellij.bpmn.bridge` — the [RpcChannel]
 * transport, the [ProcessSupervisor], and the per-feature [BridgeRouters] populating
 * one [RpcHandlerRegistry] — and exposes the host-facing API as one-line delegations.
 * The decomposition mirrors the TS-side `bridge.ts` split into `composition/`.
 *
 * **Topology.** A project-level service: one supervised bridge per project
 * window, lazily spawned on the first editor and torn down with the project.
 * Sessions are keyed by editor id so messages route correctly when several
 * editors are open at once.
 *
 * **Robustness.** The bridge is spawned from a bundled, self-contained binary
 * (no system Node). A crash is detected via process exit and the bridge is
 * respawned with backoff; each page's edits the `Document` never received are
 * written into it, every live session is re-registered from that authoritative
 * IntelliJ `Document`, and each session's [ModelerKind.stateRequests] are replayed
 * so open editors re-render. On dispose (project close / IDE exit) the process is
 * destroyed; because the bridge exits on stdin EOF, killing the JVM never
 * orphans it — the shutdown hook + `destroyForcibly` are belt-and-suspenders.
 */
@Service(Service.Level.PROJECT)
class CoreProcess(private val project: Project) : Disposable {
    // Lazy so the happy path never constructs the UI surface; shared between the
    // supervisor (spawn-failure errors) and the host-UI router.
    private val notifications = lazy { HostNotifications(project) }

    private val handlers = RpcHandlerRegistry()
    private val channel =
        RpcChannel { method, params, requestId -> handlers.dispatch(method, params, requestId) }
    private val supervisor: ProcessSupervisor =
        ProcessSupervisor(
            channel = channel,
            // Per-project cache segment so a prune never evicts another project's
            // marketplaces (getLocationHash is IntelliJ's stable per-project key).
            launcher = DefaultBridgeProcessLauncher(project.locationHash),
            // Adapt the host notifier behind the narrow port; `notifications` is
            // lazy, so the UI surface is still built only on the first error.
            notifier = BridgeErrorNotifier { message -> notifications.value.showError(message) },
            // Declared after the supervisor; safe because these lambdas only fire
            // post-construction, on the first (re)spawn or on a crash.
            onSpawned = { routers.seedAfterSpawn() },
            onRespawned = { routers.editor.reregisterLiveSessions() },
            onProcessDown = { routers.clearAfterProcessDown() },
        )
    private val deps =
        BridgeDeps(
            project = project,
            channel = channel,
            handlers = handlers,
            gson = channel.gson,
            isProcessAlive = { supervisor.isAlive },
            ensureStartedAsync = { supervisor.ensureStartedAsync() },
            parentDisposable = this,
            notifications = notifications,
            credentialStoreExecutor = orderedCredentialStoreExecutor(),
        )
    private val routers = BridgeRouters(deps)

    init {
        routers.register()

        // Keep the core's active-editor pointer in sync with the focused tab so
        // operations that target "the active editor" address the right session
        // when several editors are open. Parented to this service, so the
        // subscription dies with the project.
        val connection = project.messageBus.connect(this)
        connection.subscribe(
            FileEditorManagerListener.FILE_EDITOR_MANAGER,
            object : FileEditorManagerListener {
                override fun selectionChanged(event: FileEditorManagerEvent) {
                    event.newFile?.url?.let { routers.editor.setActiveEditor(it) }
                }
            },
        )
        // Flush the webview's unsynced changes (panel input in its debounce, a sync
        // on its way) into the buffer just before a modeler tab closes. `beforeFileClosed` (not `dispose()`) is the only
        // viable hook: the Disposer kills the JCEF browser before the editor's
        // `dispose()` runs, so the browser is only reachable here. No-ops for
        // non-modeler files (flushBeforeClose guards on a live session).
        connection.subscribe(
            FileEditorManagerListener.Before.FILE_EDITOR_MANAGER,
            object : FileEditorManagerListener.Before {
                override fun beforeFileClosed(source: FileEditorManager, file: VirtualFile) {
                    routers.editor.flushBeforeClose(file.url)
                }
            },
        )
    }

    // ── lifecycle ──────────────────────────────────────────────────────────────

    /** Pre-warms the bridge at project open so the first surface renders against a live process. */
    fun prewarm() = supervisor.prewarm()

    // ── editor sessions ──────────────────────────────────────────────────────────

    fun registerSession(session: CoreSession) = routers.editor.registerSession(session)

    fun notifyDocumentChanged(session: CoreSession, readContent: () -> String) =
        routers.editor.notifyDocumentChanged(session, readContent)

    fun forwardWebviewMessage(session: CoreSession, rawMessage: String) = routers.editor.forwardWebviewMessage(session, rawMessage)

    fun disposeSession(session: CoreSession) = routers.editor.disposeSession(session)

    /**
     * Requests an SVG export of the open diagram; [onSvg] fires with the rendered
     * SVG when the webview echoes it back. Returns `false` when no session is open
     * for [editorId]. Backs the Copy/Save Diagram as SVG actions.
     */
    fun requestDiagramSvg(editorId: String, onSvg: (String) -> Unit): Boolean =
        routers.editor.requestDiagramSvg(editorId, onSvg)

    /**
     * Flushes unsynced webview changes into the buffer before a tab closes so
     * the close doesn't drop panel input still in its debounce. Driven from the
     * `beforeFileClosed` hook below, where the JCEF browser is still alive.
     */
    fun flushBeforeClose(editorId: String) = routers.editor.flushBeforeClose(editorId)

    /** Mirrors the stored state of [kind] into the running core. */
    internal fun pushReplicatedState(kind: ReplicatedStateKind) = routers.pushReplicatedState(kind)

    /**
     * Soft-reloads every open modeler by re-registering its live session (re-seeds
     * settings, re-scans element templates, replays the render) — the fallback for
     * stale templates on setups where the filesystem watcher never fires (WSL over a
     * symlinked workspace). No JCEF hard reload, and each page's edits reach the
     * Document before the re-render, so unsaved edits survive.
     */
    fun reloadModeler() = routers.editor.reregisterLiveSessions()

    // ── template marketplace ───────────────────────────────────────────────────

    /** Fires `marketplace/add`; the core asks for the location and scope, then fetches and registers. */
    fun addMarketplace() = routers.marketplace.addMarketplace()

    /** Fires `marketplace/update` to re-fetch every configured marketplace. */
    fun updateMarketplaces() = routers.marketplace.updateMarketplaces()

    /** Fires `marketplace/remove`; the core offers the registrations, unregisters the chosen ones and prunes. */
    fun removeMarketplaces() = routers.marketplace.removeMarketplaces()

    // ── modeler commands ───────────────────────────────────────────────────────

    /** Fires `modeler/changeEngineVersion` for the given editor session (its file url). */
    fun changeEngineVersion(editorId: String) =
        routers.modelerCommands.changeEngineVersion(editorId)

    fun changeLanguage() = routers.modelerCommands.changeLanguage()

    /** Fires `linting/toggle`; the bridge flips the user's lint choice. */
    fun toggleLinting() = routers.modelerCommands.toggleLinting()

    /** Fires `migration/migrateAll` for the project's workspace root. */
    fun migrateAllDiagrams() = routers.modelerCommands.migrateAllDiagrams()

    /** Fires `layout/format` for the core's active editor session. */
    fun formatDiagram() = routers.modelerCommands.formatDiagram()

    /** Fires `layout/cleanup`; nothing is removed before the user confirms. */
    fun cleanupDiagram() = routers.modelerCommands.cleanupDiagram()

    /** Fires `elementIds/generate` for the core's active editor session. */
    fun generateElementIds() = routers.modelerCommands.generateElementIds()

    /** The Element IDs tool window's checkboxes, selected rows, Apply and Discard. */
    internal val elementIdReviewActions: ElementIdReviewActions get() = routers.elementIdReview

    /** Fires `deployment/switchTarget`; the core shows the target picker. */
    fun switchDeploymentTarget() = routers.modelerCommands.switchDeploymentTarget()

    /** Fires `deployment/deployFiles`; the core picks files and deploys to the active target. */
    fun deployFiles() = routers.modelerCommands.deployFiles()

    /** Fires `deployment/deployActive`; the core saves and deploys the active diagram. */
    fun deployDiagram() = routers.modelerCommands.deployDiagram()

    /** Fires `deployment/verify`; the core reconciles the ledger against the C7 engine. */
    fun verifyDeployment() = routers.modelerCommands.verifyDeployment()

    /** Fires `deployment/statusBarMenu`; the core shows the switch/verify chooser. */
    fun deploymentStatusMenu() = routers.modelerCommands.deploymentStatusMenu()

    /**
     * Fires `script/openAll` for the Tools-menu action; the bridge asks the active
     * BPMN webview for its inline script tasks and writes a file for each. No tabs
     * open — live sync starts when the user opens a generated file (adoption).
     */
    fun openAllScriptTasks() = routers.script.openAllScriptTasks()

    // ── deployment tool window ─────────────────────────────────────────────────

    fun registerDeploymentWindow(sink: (String) -> Unit) = routers.deployment.registerDeploymentWindow(sink)

    fun unregisterDeploymentWindow() = routers.deployment.unregisterDeploymentWindow()

    fun forwardDeploymentMessage(rawMessage: String) = routers.deployment.forwardDeploymentMessage(rawMessage)

    fun setDeploymentOpen(open: Boolean) = routers.deployment.setDeploymentOpen(open)

    // ── add-ons view (the BPMN Modeler tool window's Add-ons tab) ─────────────

    fun registerAddOnsWindow(post: (String) -> Unit, reload: () -> Unit) = routers.addOns.registerWindow(post, reload)

    fun unregisterAddOnsWindow() = routers.addOns.unregisterWindow()

    fun forwardAddOnsMessage(rawMessage: String) = routers.addOns.forwardMessage(rawMessage)

    fun setAddOnsOpen(open: Boolean) = routers.addOns.setOpen(open)

    /** Fires `addOns/refresh`; the core reads every add-on again, installed packages, stored approvals and the trust included. */
    fun refreshAddOns() = routers.refreshAddOns()

    /** Fires `addOns/review`, starting the bridge; the Add-ons tab is already shown. */
    fun reviewAddOns() = routers.addOns.review()

    // ── diff ─────────────────────────────────────────────────────────────────────

    internal fun openDiff(
        diffId: String,
        origin: String,
        beforeUri: String,
        beforeContent: String,
        postToBefore: (String) -> Unit,
        afterUri: String,
        afterContent: String,
        postToAfter: (String) -> Unit,
        elementXmlDiff: ElementXmlDiffSlot,
    ) = routers.diff.openDiff(
        diffId,
        origin,
        beforeUri,
        beforeContent,
        postToBefore,
        afterUri,
        afterContent,
        postToAfter,
        elementXmlDiff,
    )

    fun elementXmlDiffClosed(diffKey: String) = routers.diff.elementXmlDiffClosed(diffKey)

    fun forwardDiffMessage(paneUri: String, rawMessage: String) = routers.diff.forwardDiffMessage(paneUri, rawMessage)

    fun disposeDiff(diffId: String) = routers.diff.disposeDiff(diffId)

    override fun dispose() {
        supervisor.dispose()
        // dispose() sets `disposed`, so handleExit skips onProcessDown on the
        // project-close path; clear spinners here so none survives the teardown.
        routers.hostUi.clearProgress()
        routers.hostUi.expireActionNotices()
        routers.editor.clear()
        routers.diff.clear()
        routers.deployment.clear()
        routers.addOns.clear()
    }
}
