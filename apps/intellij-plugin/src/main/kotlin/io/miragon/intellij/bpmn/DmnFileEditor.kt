package io.miragon.intellij.bpmn

import com.intellij.openapi.components.service
import com.intellij.openapi.project.Project
import com.intellij.openapi.vfs.VirtualFile

/**
 * The editor of a `.dmn` file: the DMN webview in a browser loaded when the tab
 * opens. Only the BPMN page is pre-warmed, as a second idle browser per project
 * would cost every user of BPMN alone.
 */
class DmnFileEditor(
    project: Project,
    file: VirtualFile,
) : ModelerFileEditor(project, file, ModelerKind.DMN, { WarmBrowser(service<WebviewServer>().dmnUrl()) })
