package io.miragon.intellij.bpmn

import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.ide.CopyPasteManager
import java.awt.datatransfer.StringSelection

/**
 * Tools ▸ Copy Diagram as SVG — exports the focused diagram to SVG and copies it
 * onto the system clipboard. The IntelliJ counterpart of the VS Code
 * `miragon.bpmnModeler.copyAsSvg` command.
 *
 * The export round-trips through the webview (`GetDiagramAsSVGCommand`), so the
 * result arrives asynchronously in the callback rather than as a return value.
 */
class CopyDiagramAsSvgAction : BpmnEditorAction() {
    override fun actionPerformed(event: AnActionEvent) {
        val project = event.project ?: return
        val editor = selectedBpmnEditor(project) ?: return
        project.getService(CoreProcess::class.java).requestDiagramSvg(editor.file.url) { svg ->
            ApplicationManager.getApplication().invokeLater {
                CopyPasteManager.getInstance().setContents(StringSelection(svg))
                HostNotifications(project).showInfo("Diagram copied to clipboard as SVG.")
            }
        }
    }
}
