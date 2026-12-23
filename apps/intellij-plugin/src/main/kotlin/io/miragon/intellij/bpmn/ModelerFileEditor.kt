package io.miragon.intellij.bpmn

import com.intellij.openapi.components.service
import com.intellij.openapi.diagnostic.Logger
import com.intellij.openapi.editor.event.DocumentEvent
import com.intellij.openapi.editor.event.DocumentListener
import com.intellij.openapi.fileEditor.FileDocumentManager
import com.intellij.openapi.fileEditor.FileEditor
import com.intellij.openapi.fileEditor.FileEditorState
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.util.UserDataHolderBase
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.ui.jcef.JBCefApp
import com.intellij.util.ui.UIUtil
import java.awt.BorderLayout
import java.beans.PropertyChangeListener
import javax.swing.JComponent
import javax.swing.JLabel
import javax.swing.JPanel
import javax.swing.SwingConstants

/**
 * JCEF-backed editor that renders a modeler file of one [ModelerKind] with its
 * webview, driven by the **out-of-process modeler core** ([CoreProcess]).
 *
 * This editor is deliberately dumb: it owns the browser and the message pipes,
 * but no protocol logic. Every webview message is forwarded verbatim to the
 * core, and every core→webview message is pushed straight into the page. The
 * actual handling (engine detection, render, document sync) happens in the
 * shared TypeScript core, which needs no Kotlin reimplementation.
 *
 * The browser comes pre-loaded from [takeBrowser] so the open path skips the
 * cold spawn + bundle fetch + modeler init where the kind has one pre-warmed;
 * this editor only binds it to the core session ([WarmBrowser.bind]).
 *
 * Pipes:
 *  - assets are served by the shared [WebviewServer] over loopback HTTP;
 *  - JS → JVM uses the [WarmBrowser]'s `JBCefJSQuery`; the page's shim buffers
 *    outgoing messages and flushes once the sink is injected at bind;
 *  - JVM → JS uses `window.postMessage`, the channel the webview listens on.
 */
abstract class ModelerFileEditor(
    private val project: Project,
    private val file: VirtualFile,
    private val kind: ModelerKind,
    private val takeBrowser: () -> WarmBrowser,
) : UserDataHolderBase(), FileEditor {
    private val log = Logger.getInstance(ModelerFileEditor::class.java)

    private val component: JComponent

    // The core is a project-level service: one supervised bridge per project
    // window, torn down deterministically when the project closes.
    private val coreProcess: CoreProcess? =
        if (JBCefApp.isSupported()) project.service<CoreProcess>() else null
    private var session: CoreSession? = null
    private var browserComponent: JComponent? = null

    init {
        component =
            if (!JBCefApp.isSupported()) {
                unavailableLabel(
                    "JCEF (embedded Chromium) is not available in this IDE.<br>" +
                        "Use an IntelliJ 2024.2+ build that bundles JCEF.",
                )
            } else {
                try {
                    buildBrowserEditor()
                } catch (e: Throwable) {
                    // Even with JBCefApp.isSupported(), the JCEF browser ctor can throw
                    // — e.g. ide.browser.jcef.osr.enabled=false makes it fail outright.
                    // Show the unavailable label (with the cause) instead of letting
                    // this propagate: an uncaught throw here makes the platform silently
                    // drop the user to the plain-text tab with no explanation.
                    log.warn("Failed to create the ${kind.displayName} modeler browser", e)
                    unavailableLabel(
                        "The ${kind.displayName} modeler could not start in this IDE.<br>" +
                            "Details: ${e.message ?: e.javaClass.simpleName}",
                    )
                }
            }
    }

    /**
     * Builds the JCEF-backed editor and wires it to the core. Extracted so its
     * failure (a throwing browser ctor) is caught in [init] and turned into the
     * unavailable-editor label rather than a silent XML-tab fallback.
     */
    private fun buildBrowserEditor(): JComponent {
        // Ownership of the browser transfers here: parented to this editor, disposed on close.
        val warm = takeBrowser()
        Disposer.register(this, warm)
        browserComponent = warm.browser.component
        val content = JPanel(BorderLayout()).apply { add(warm.browser.component) }

        // The editor id must match the core's session key (scheme-qualified URI).
        val editorId = file.url
        val coreSession =
            CoreSession(
                editorId,
                file,
                project,
                kind,
                reloadPage = { warm.reload() },
                onReplaced = { UIUtil.invokeLaterIfNeeded { showReplacedNotice(content) } },
            ) { json ->
                // JSON is a valid JS object-literal expression; embed it directly.
                warm.browser.cefBrowser.executeJavaScript(
                    "window.postMessage($json, '*');",
                    warm.browser.cefBrowser.url,
                    0,
                )
            }
        // Publish the session before registering so dispose() can tear it down even
        // if a later wiring step throws after registration.
        session = coreSession

        // Register before binding the browser so the core has the session ready
        // when bind() flushes the webview's first (buffered) file request.
        coreProcess!!.registerSession(coreSession)

        // Mirror the live IntelliJ Document into the core so external edits
        // (git revert/checkout, the plain-text tab, another tool) re-render the
        // diagram. The core's own write-backs also fire this; the router skips
        // them without ever reading the text. Parented to this editor, so the
        // listener is removed when the tab closes.
        FileDocumentManager.getInstance().getDocument(file)?.addDocumentListener(
            object : DocumentListener {
                override fun documentChanged(event: DocumentEvent) {
                    coreProcess.notifyDocumentChanged(coreSession) { event.document.text }
                }
            },
            this,
        )

        // Follow the IDE color theme: push a theme update into the page on
        // every LaF / editor-scheme change so `automatic` colorTheme tracks
        // the IDE live. Parented to this editor, so the callback is removed
        // when the tab closes.
        service<IdeThemeSignal>().follow(this, warm.browser.cefBrowser)

        // Wire the JS→JVM forwarder and inject the sink; this flushes the
        // buffered file request, which now reaches the registered session.
        warm.bind { request -> coreProcess.forwardWebviewMessage(coreSession, request) }

        // A modeler is now open. On out-of-process-JCEF Windows setups the OSR
        // pipeline makes the canvas feel one interaction behind; surface the fix
        // once (self-cancelling once the VM option is applied).
        maybeNotifyOutOfProcessJcef(project)

        return content
    }

    // The page stays locked once another editor of the file took its session, so it is not shown.
    private fun showReplacedNotice(content: JPanel) {
        browserComponent = null
        content.removeAll()
        content.add(
            unavailableLabel("Another ${kind.displayName} Modeler editor now edits this file.<br>Close this tab."),
        )
        content.revalidate()
        content.repaint()
    }

    private fun unavailableLabel(htmlBody: String): JComponent =
        JLabel("<html><center>$htmlBody</center></html>", SwingConstants.CENTER)

    override fun getComponent(): JComponent = component

    override fun getPreferredFocusedComponent(): JComponent = browserComponent ?: component

    override fun getName(): String = "${kind.displayName} Modeler"

    override fun getFile(): VirtualFile = file

    override fun setState(state: FileEditorState) = Unit

    override fun isModified(): Boolean = false

    override fun isValid(): Boolean = true

    override fun addPropertyChangeListener(listener: PropertyChangeListener) = Unit

    override fun removePropertyChangeListener(listener: PropertyChangeListener) = Unit

    override fun dispose() {
        session?.let { coreProcess?.disposeSession(it) }
    }
}
