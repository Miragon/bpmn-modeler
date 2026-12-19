package io.miragon.intellij.bpmn

import com.intellij.openapi.components.service
import com.intellij.openapi.project.Project
import com.intellij.openapi.vfs.VirtualFile

/**
 * The editor of a `.bpmn` file: the bpmn-js webview in a browser that
 * [BrowserPrewarmService] loaded ahead of the tab.
 */
class BpmnFileEditor(
    project: Project,
    file: VirtualFile,
) : ModelerFileEditor(project, file, ModelerKind.BPMN, { project.service<BrowserPrewarmService>().take() })
