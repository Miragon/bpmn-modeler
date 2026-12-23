package io.miragon.intellij.bpmn

import com.intellij.openapi.project.Project
import com.intellij.openapi.vfs.VirtualFile

/**
 * One open modeler editor as the host tracks it.
 *
 * [editorId] is the [VirtualFile.getUrl] (e.g. `file:///path`) — the same
 * scheme-qualified key the core's `EditorSessionStore` uses, so core→host
 * messages route back to the correct editor when several are open at once.
 * [kind] names the editor the core runs for it, BPMN unless the file is a
 * decision model. [postToWebview] pushes a complete JSON message into this
 * editor's JCEF browser, and [reloadPage] loads that browser's page anew.
 * [onReplaced] runs once a second editor of the same file took the session over.
 */
class CoreSession(
    val editorId: String,
    val file: VirtualFile,
    val project: Project,
    val kind: ModelerKind = ModelerKind.BPMN,
    val reloadPage: () -> Unit = {},
    val onReplaced: () -> Unit = {},
    val postToWebview: (String) -> Unit,
)
