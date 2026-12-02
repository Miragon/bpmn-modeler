package io.miragon.intellij.bpmn

import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.project.DumbAwareAction
import com.intellij.openapi.project.Project

/**
 * A Tools action on the BPMN diagram of the selected tab, enabled only while a BPMN modeler is
 * selected. A DMN tab is a bridge session too, so the bridge would aim the command at a page that
 * ignores it.
 */
abstract class BpmnEditorAction : DumbAwareAction() {
    override fun update(event: AnActionEvent) {
        event.presentation.isEnabled = event.project?.let(::selectedBpmnEditor) != null
    }

    // EDT: off the EDT the platform reads the main window's selected tab, not the focused window's.
    override fun getActionUpdateThread(): ActionUpdateThread = ActionUpdateThread.EDT
}

/** The BPMN modeler in the selected tab of [project]; none while a DMN modeler, a text editor or no editor is. */
internal fun selectedBpmnEditor(project: Project): BpmnFileEditor? =
    FileEditorManager.getInstance(project).selectedEditor as? BpmnFileEditor
