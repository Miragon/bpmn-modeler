package io.miragon.intellij.bpmn

import com.intellij.openapi.fileEditor.FileEditor
import com.intellij.openapi.fileEditor.FileEditorPolicy
import com.intellij.openapi.fileEditor.FileEditorProvider
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.vfs.VirtualFile

/**
 * Binds the JCEF DMN editor to `.dmn` files.
 *
 * Placed before the default text editor rather than hiding it, like
 * [BpmnFileEditorProvider], so the round-tripped XML stays reachable on the
 * plain-text tab.
 */
class DmnFileEditorProvider : FileEditorProvider, DumbAware {
    override fun accept(project: Project, file: VirtualFile): Boolean = ModelerKind.DMN.opens(file.name)

    override fun createEditor(project: Project, file: VirtualFile): FileEditor = DmnFileEditor(project, file)

    override fun getEditorTypeId(): String = "dmn-modeler-editor"

    override fun getPolicy(): FileEditorPolicy = FileEditorPolicy.PLACE_BEFORE_DEFAULT_EDITOR
}
