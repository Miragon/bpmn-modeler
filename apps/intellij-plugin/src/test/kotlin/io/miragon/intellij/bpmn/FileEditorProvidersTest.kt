package io.miragon.intellij.bpmn

import com.intellij.openapi.fileEditor.FileEditorPolicy
import com.intellij.openapi.fileEditor.FileEditorProvider
import com.intellij.openapi.fileEditor.ex.FileEditorProviderManager
import com.intellij.testFramework.LightVirtualFile
import com.intellij.testFramework.junit5.TestApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Test

@TestApplication
class FileEditorProvidersTest {
    private val projectFixture = projectFixtureWithoutServicePreload()

    private fun FileEditorProvider.takes(fileName: String) = accept(projectFixture.get(), LightVirtualFile(fileName))

    @Test
    fun `the bpmn provider takes bpmn files and no dmn file`() {
        val provider = BpmnFileEditorProvider()

        assertEquals(listOf(true, true, false), listOf("order.bpmn", "order.bpmn20.xml", "decision.dmn").map { provider.takes(it) })
    }

    @Test
    fun `the dmn provider takes dmn files and no bpmn file`() {
        val provider = DmnFileEditorProvider()

        assertEquals(listOf(true, false, false), listOf("decision.dmn", "order.bpmn", "order.bpmn20.xml").map { provider.takes(it) })
    }

    @Test
    fun `the platform opens each file in the modeler the plugin descriptor registers for it`() {
        val manager = FileEditorProviderManager.getInstance()

        fun idsFor(fileName: String) = manager.getProviderList(projectFixture.get(), LightVirtualFile(fileName)).map { it.editorTypeId }

        val forDecision = idsFor("decision.dmn")
        val forOrder = idsFor("order.bpmn")

        assertEquals(listOf(true, false), listOf("dmn-modeler-editor" in forDecision, "bpmn-modeler-editor" in forDecision), "decision.dmn: $forDecision")
        assertEquals(listOf(false, true), listOf("dmn-modeler-editor" in forOrder, "bpmn-modeler-editor" in forOrder), "order.bpmn: $forOrder")
    }

    @Test
    fun `both providers keep the plain text tab next to the modeler`() {
        listOf(BpmnFileEditorProvider(), DmnFileEditorProvider()).forEach {
            assertEquals(FileEditorPolicy.PLACE_BEFORE_DEFAULT_EDITOR, it.policy)
        }
    }

    @Test
    fun `each provider has an editor type id of its own, which the IDE stores per file`() {
        assertEquals("bpmn-modeler-editor", BpmnFileEditorProvider().editorTypeId)
        assertEquals("dmn-modeler-editor", DmnFileEditorProvider().editorTypeId)
        assertNotEquals(BpmnFileEditorProvider().editorTypeId, DmnFileEditorProvider().editorTypeId)
    }
}
