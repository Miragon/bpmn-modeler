package io.miragon.intellij.bpmn

import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.project.Project

/**
 * Tools ▸ Change Engine Version — picks a new Camunda engine version for the
 * focused diagram and rewrites its `executionPlatformVersion`. The IntelliJ
 * counterpart of the VS Code `miragon.bpmnModeler.changeEngineVersion` command.
 *
 * The version picker, XML rewrite, re-render, and status-bar update all happen
 * core-side over the bridge; the host only forwards the editor id.
 */
class ChangeEngineVersionAction : BpmnEditorAction() {
    override fun actionPerformed(event: AnActionEvent) {
        changeEngineVersionOfSelectedDiagram(event.project ?: return)
    }

    companion object {
        /** Also the engine widget's click, so both ask about the same diagram. */
        fun changeEngineVersionOfSelectedDiagram(project: Project) {
            val editor = selectedBpmnEditor(project) ?: return
            // Pass the session key explicitly (the file url) rather than relying on the
            // bridge's active-editor pointer, so the right session is targeted.
            project.getService(CoreProcess::class.java).changeEngineVersion(editor.file.url)
        }
    }
}
