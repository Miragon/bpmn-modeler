package io.miragon.intellij.bpmn

import com.intellij.openapi.actionSystem.ActionManager
import com.intellij.openapi.actionSystem.ActionPlaces
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.DefaultActionGroup
import com.intellij.openapi.actionSystem.impl.SimpleDataContext
import com.intellij.openapi.fileEditor.FileEditor
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.fileEditor.FileEditorProvider
import com.intellij.openapi.fileEditor.TextEditor
import com.intellij.testFramework.LightVirtualFile
import com.intellij.testFramework.junit5.TestApplication
import com.intellij.testFramework.runInEdtAndWait
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

@TestApplication
class BpmnModelerActionsTest {
    private val projectFixture = projectFixtureWithoutServicePreload()

    private fun ids(vararg names: String) = names.map { "io.miragon.bpmn-modeler.$it" }.toSet()

    // Each Tools action is in one of these two sets, so a new one has to be put in one of them. An action on the
    // BPMN diagram of the selected tab extends BpmnEditorAction.
    private val onDiagram =
        ids(
            "formatDiagram",
            "cleanupDiagram",
            "generateElementIds",
            "openAllScriptTasks",
            "changeEngineVersion",
            "copyDiagramAsSvg",
            "saveDiagramAsSvg",
            "verifyDeployment",
            "reloadModeler",
        )

    // These work at project or application level, create a model, or act on any deployable file, DMN included.
    private val withoutDiagram =
        ids(
            "newBpmnModel",
            "newDmnModel",
            "migrateAllDiagrams",
            "changeModelerLanguage",
            "toggleAutomaticFormPreview",
            "deployDiagram",
            "deployFiles",
            "switchDeploymentTarget",
            "addMarketplace",
            "updateMarketplaces",
            "removeMarketplace",
            "reviewAddOns",
        )

    private fun toolsActions(): Map<String, AnAction> {
        val manager = ActionManager.getInstance()
        val tools = manager.getAction("MiragonBpmn.Tools") as DefaultActionGroup
        return tools.getChildActionsOrStubs().mapNotNull(manager::getId).associateWith { checkNotNull(manager.getAction(it)) }
    }

    // The platform's test editor manager builds an editor with the provider a file names, as the IDE does with the
    // provider it picks for the file's type, and selects the file opened last.
    private fun openedBy(provider: FileEditorProvider, fileName: String) =
        LightVirtualFile(fileName).apply { putUserData(FileEditorProvider.KEY, provider) }

    private fun bpmnTab(name: String = "order.bpmn") = openedBy(BpmnFileEditorProvider(), name)

    private fun dmnTab(name: String = "decision.dmn") = openedBy(DmnFileEditorProvider(), name)

    /** The editor selected once [files] are open, the last one in front, and whether each action on a diagram is enabled then. */
    private fun selecting(vararg files: LightVirtualFile): Pair<FileEditor?, Map<String, Boolean>> {
        val project = projectFixture.get()
        var result: Pair<FileEditor?, Map<String, Boolean>> = null to emptyMap()
        runInEdtAndWait {
            val manager = FileEditorManager.getInstance(project)
            try {
                files.forEach { manager.openFile(it, true) }
                result =
                    manager.selectedEditor to
                    toolsActions().filterKeys { it in onDiagram }.mapValues { (_, action) ->
                        val event =
                            AnActionEvent.createFromAnAction(action, null, ActionPlaces.UNKNOWN, SimpleDataContext.getProjectContext(project))
                        action.update(event)
                        event.presentation.isEnabled
                    }
            } finally {
                files.reversed().forEach(manager::closeFile)
            }
        }
        return result
    }

    private fun assertSelecting(vararg files: LightVirtualFile, editor: Class<out FileEditor>?, enabled: Boolean) {
        val (selected, states) = selecting(*files)

        if (editor == null) assertNull(selected) else assertInstanceOf(editor, selected)
        assertEquals(onDiagram.associateWith { enabled }, states)
    }

    @Test
    fun `every Tools action is either on a BPMN diagram or named as one that needs none`() {
        var onDiagramNow = emptySet<String>()
        var withoutDiagramNow = emptySet<String>()
        runInEdtAndWait {
            val (gated, others) = toolsActions().entries.partition { it.value is BpmnEditorAction }
            onDiagramNow = gated.map { it.key }.toSet()
            withoutDiagramNow = others.map { it.key }.toSet()
        }

        assertEquals(onDiagram, onDiagramNow, "the Tools actions that extend BpmnEditorAction")
        assertEquals(withoutDiagram, withoutDiagramNow, "the other Tools actions")
    }

    @Test
    fun `every action on a BPMN diagram is enabled while a BPMN modeler tab is selected`() =
        assertSelecting(bpmnTab(), editor = BpmnFileEditor::class.java, enabled = true)

    @Test
    fun `every action on a BPMN diagram is enabled while a BPMN modeler tab is selected in front of a DMN tab`() =
        assertSelecting(dmnTab(), bpmnTab(), editor = BpmnFileEditor::class.java, enabled = true)

    @Test
    fun `every action on a BPMN diagram is disabled while a DMN modeler tab is selected`() =
        assertSelecting(dmnTab(), editor = DmnFileEditor::class.java, enabled = false)

    @Test
    fun `every action on a BPMN diagram is disabled while a DMN modeler tab is selected in front of a BPMN tab`() =
        assertSelecting(bpmnTab(), dmnTab(), editor = DmnFileEditor::class.java, enabled = false)

    @Test
    fun `every action on a BPMN diagram is disabled while a text editor is selected`() =
        assertSelecting(LightVirtualFile("notes.txt"), editor = TextEditor::class.java, enabled = false)

    // The plain text tab of a .bpmn file is a text editor with the file's name.
    @Test
    fun `every action on a BPMN diagram is disabled while the text of a BPMN file is selected in front of its tab`() =
        assertSelecting(bpmnTab(), LightVirtualFile("source.bpmn"), editor = TextEditor::class.java, enabled = false)

    @Test
    fun `every action on a BPMN diagram is disabled while no editor is open`() =
        assertSelecting(editor = null, enabled = false)
}
