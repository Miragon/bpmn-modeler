package io.miragon.intellij.bpmn

import com.intellij.openapi.actionSystem.AnActionEvent

/**
 * Tools ▸ Reload Modeler — soft-reloads every open BPMN modeler by re-registering
 * its live session, so freshly copied or edited element templates appear without
 * closing the tab. There is no JCEF hard reload, and each page's edits are written
 * into the Document before the re-render, so unsaved diagram edits survive.
 *
 * The fallback for setups where the element-template filesystem watcher never
 * fires — most notably a WSL working tree reached through a Windows symlink, where
 * no inotify event ever reaches the IDE.
 */
class ReloadModelerAction : BpmnEditorAction() {
    override fun actionPerformed(event: AnActionEvent) {
        val project = event.project ?: return
        // getServiceIfCreated: never spawn a bridge just to reload nothing — with no
        // editor open there is no live session to re-register anyway.
        project.getServiceIfCreated(CoreProcess::class.java)?.reloadModeler()
    }
}
