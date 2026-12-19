package io.miragon.intellij.bpmn

import com.google.gson.JsonParser
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

/** Runs `elementTemplatePreviewMessages.cases.json`, which `libs/shared` pins to its message classes. */
class ElementTemplatePreviewMessagesTest {
    private val messages = readTypeScriptJson("miragon.elementTemplatePreviewMessages").asJsonObject

    @Test
    fun `hands the page the file with the locale to render it in`() {
        val expected = messages.getAsJsonObject("fileQuery")

        val query = ElementTemplatePreviewMessages.fileQuery(expected.get("content").asString, expected.get("locale").asString)

        assertEquals(expected, JsonParser.parseString(query))
    }

    @Test
    fun `tells the page a new language`() {
        val expected = messages.getAsJsonObject("languageQuery")

        val query = ElementTemplatePreviewMessages.languageQuery(expected.get("locale").asString)

        assertEquals(expected, JsonParser.parseString(query))
    }

    @Test
    fun `knows what to do with every command the page may post`() {
        messages.getAsJsonArray("commands").map { it.asString }.forEach { type ->
            assertNotEquals(ElementTemplatePreviewMessages.PageRoute.UNKNOWN, ElementTemplatePreviewMessages.routeOf(type), type)
        }
    }

    @Test
    fun `reports a command the protocol has added since`() {
        assertEquals(ElementTemplatePreviewMessages.PageRoute.UNKNOWN, ElementTemplatePreviewMessages.routeOf("NewCommand"))
    }

    @Test
    fun `reads what the page sends`() {
        assertEquals(
            ElementTemplatePreviewMessages.PageMessage(ElementTemplatePreviewMessages.GET_FILE, null),
            ElementTemplatePreviewMessages.parse(messages.get("getFile").toString()),
        )
        assertEquals(
            ElementTemplatePreviewMessages.PageMessage(
                ElementTemplatePreviewMessages.LOG_ERROR,
                "boom",
                messages.getAsJsonObject("logError").get("stack").asString,
            ),
            ElementTemplatePreviewMessages.parse(messages.get("logError").toString()),
        )
    }

    @Test
    fun `logs an error with its stack under the message`() {
        val error = ElementTemplatePreviewMessages.parse(messages.get("logError").toString())!!

        assertEquals("boom\n${error.stack}", error.logText)
    }

    @Test
    fun `logs a warning without the stack only an error carries`() {
        val warning = ElementTemplatePreviewMessages.PageMessage("LogWarningCommand", "careful", "at x")

        assertEquals("careful", warning.logText)
    }

    @Test
    fun `logs the page's info at info`() {
        assertEquals(ElementTemplatePreviewMessages.PageRoute.LOG_INFO, ElementTemplatePreviewMessages.routeOf("LogInfoCommand"))
    }

    @Test
    fun `ignores what is not a page message`() {
        assertNull(ElementTemplatePreviewMessages.parse("not json"))
        assertNull(ElementTemplatePreviewMessages.parse("[]"))
        assertNull(ElementTemplatePreviewMessages.parse("""{"message":"no type"}"""))
    }

}
