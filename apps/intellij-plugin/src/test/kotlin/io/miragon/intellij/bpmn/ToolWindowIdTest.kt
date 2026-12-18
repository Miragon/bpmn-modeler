package io.miragon.intellij.bpmn

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * The tool window id is the key IntelliJ looks a window up and stores its saved
 * layout under. A factory whose `TOOL_WINDOW_ID` drifts from plugin.xml gets
 * null from `getToolWindow` and its callers stop silently.
 */
class ToolWindowIdTest {
    private val pluginXml: String by lazy {
        requireNotNull(javaClass.getResource("/META-INF/plugin.xml")) { "plugin.xml is not on the test classpath" }.readText()
    }

    private fun registeredIdsByFactory(): Map<String, String> =
        Regex("""<toolWindow\b[^>]*>""").findAll(pluginXml).associate { tag ->
            attribute(tag.value, "factoryClass") to attribute(tag.value, "id")
        }

    private fun attribute(
        tag: String,
        name: String,
    ): String = requireNotNull(Regex("""\b$name="([^"]+)"""").find(tag)) { "$tag declares no $name" }.groupValues[1]

    @Test
    fun `gives every tool window factory the id plugin xml registers it under`() {
        val registered = registeredIdsByFactory()
        val declared = registered.keys.associateWith { Class.forName(it).getField("TOOL_WINDOW_ID").get(null) }

        assertTrue(registered.isNotEmpty(), "plugin.xml registers no tool window")
        assertEquals(registered, declared)
    }
}
