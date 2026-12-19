package io.miragon.intellij.bpmn

import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.project.DumbAwareAction

/**
 * Tools ▸ New DMN Model (also Project view ▸ New) — creates an empty `.dmn` file
 * and opens it in the modeler. The IntelliJ counterpart of the VS Code
 * `miragon.dmnModeler.newDiagram` command.
 *
 * The file is created **empty** on purpose, like [NewBpmnModelAction]'s: opening
 * an empty `.dmn` makes the core's `display()` write the decision table scaffold,
 * which keeps that scaffold single-sourced in the core instead of replicated in Kotlin.
 */
class NewDmnModelAction : DumbAwareAction() {
    override fun actionPerformed(event: AnActionEvent) {
        NewModelSupport.createModelFile(
            event,
            FILE_DIALOG,
            defaultName = "decision.dmn",
        )
    }

    internal companion object {
        val FILE_DIALOG = NewModelFileDialog("New DMN Model", "Create a new empty DMN decision", "dmn")
    }
}
