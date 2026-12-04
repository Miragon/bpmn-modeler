package io.miragon.intellij.bpmn

import com.intellij.openapi.actionSystem.AnActionEvent

/**
 * Tools ▸ Format Diagram — rearranges the BPMN diagram of the selected tab left to right and
 * reroutes its connections, touching only diagram interchange. The whole rearrange is one undo
 * step in the editor.
 */
class FormatDiagramAction : BpmnEditorAction() {
    override fun actionPerformed(event: AnActionEvent) {
        val project = event.project ?: return
        project.getService(CoreProcess::class.java).formatDiagram()
    }
}
