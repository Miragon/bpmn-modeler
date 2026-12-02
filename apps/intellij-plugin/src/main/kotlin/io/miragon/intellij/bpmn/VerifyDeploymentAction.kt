package io.miragon.intellij.bpmn

import com.intellij.openapi.actionSystem.AnActionEvent

/**
 * Tools ▸ Verify Deployment on Engine — reconciles the focused diagram's ledger
 * row against the active Camunda 7 target. The IntelliJ counterpart of
 * `bpmn-modeler.verifyDeployment`; lookup, reconcile, and notifications all
 * happen core-side.
 */
class VerifyDeploymentAction : BpmnEditorAction() {
    override fun actionPerformed(event: AnActionEvent) {
        val project = event.project ?: return
        project.getService(CoreProcess::class.java).verifyDeployment()
    }
}
