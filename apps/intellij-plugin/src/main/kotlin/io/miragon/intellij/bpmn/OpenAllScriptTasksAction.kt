package io.miragon.intellij.bpmn

import com.intellij.openapi.actionSystem.AnActionEvent

/**
 * Tools ▸ Generate Script Files for Script Tasks — writes a file for every inline
 * script task of the BPMN diagram of the selected tab, opening no tabs. Live sync into the
 * model starts only when the user opens a generated file (adoption).
 */
class OpenAllScriptTasksAction : BpmnEditorAction() {
    override fun actionPerformed(event: AnActionEvent) {
        val project = event.project ?: return
        project.getService(CoreProcess::class.java).openAllScriptTasks()
    }
}
