package io.miragon.intellij.bpmn

import com.intellij.openapi.actionSystem.AnActionEvent

/**
 * Tools ▸ Generate IDs from Names: the BPMN diagram of the selected tab opens its review of IDs
 * generated from element names.
 */
class GenerateElementIdsAction : BpmnEditorAction() {
    override fun actionPerformed(event: AnActionEvent) {
        val project = event.project ?: return
        project.getService(CoreProcess::class.java).generateElementIds()
    }

    companion object {
        const val ID = "io.miragon.bpmn-modeler.generateElementIds"
    }
}
