package io.miragon.intellij.bpmn

import com.intellij.openapi.fileTypes.FileTypeManager
import com.intellij.testFramework.junit5.TestApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

@TestApplication
class DmnFileTypeTest {
    private val fileTypes get() = FileTypeManager.getInstance()

    @Test
    fun `a dmn file has the dmn file type`() {
        assertEquals(DmnFileType, fileTypes.getFileTypeByFileName("decision.dmn"))
    }

    @Test
    fun `a bpmn file keeps its own file type`() {
        assertEquals(BpmnFileType, fileTypes.getFileTypeByFileName("order.bpmn"))
    }

    @Test
    fun `every file type of the plugin has a display name of its own, which the platform reports a clash of`() {
        val names = fileTypes.registeredFileTypes.filter { it.javaClass.name.startsWith("io.miragon.") }.map { it.displayName }

        assertTrue(names.size >= 2, "the plugin registers a file type for bpmn and one for dmn: $names")
        assertEquals(names.distinct(), names)
    }
}
