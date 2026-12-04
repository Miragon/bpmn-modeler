package io.miragon.intellij.bpmn

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import org.junit.jupiter.params.provider.ValueSource

class ModelerKindTest {
    private fun requestedTypes(kind: ModelerKind): List<String> =
        kind.stateRequests.map { Regex(""""type":"(\w+)"""").find(it)!!.groupValues[1] }

    @Test
    fun `names the editor kinds the bridge accepts on session register`() {
        assertEquals(
            readTypeScriptStringArray("miragon.editorSessionProtocol", "EDITOR_KINDS"),
            ModelerKind.entries.map { it.wireName },
        )
    }

    @ParameterizedTest
    @CsvSource(
        "order.bpmn, BPMN",
        "ORDER.BPMN, BPMN",
        "order.bpmn20.xml, BPMN",
        "decision.dmn, DMN",
        "Decision.DMN, DMN",
    )
    fun `opens a file in the editor its name ends in and in no other`(fileName: String, kind: ModelerKind) {
        assertEquals(listOf(kind), ModelerKind.entries.filter { it.opens(fileName) })
    }

    @ParameterizedTest
    @ValueSource(strings = ["notes.txt", "pom.xml", "order.bpmn.bak", "decision.dmn.xml", "dmn", "bpmn20"])
    fun `opens no file of another type`(fileName: String) {
        assertEquals(emptyList<ModelerKind>(), ModelerKind.entries.filter { it.opens(fileName) })
    }

    @Test
    fun `names the query that renders a document in the page`() {
        val queryTypes =
            Regex("""class \w+ extends Query<"(\w+)">""")
                .findAll(readTypeScriptFile("miragon.modelerMessages"))
                .map { it.groupValues[1] }
                .toSet()

        ModelerKind.entries.forEach { kind ->
            assertEquals(true, kind.fileQueryType in queryTypes, "$kind renders through ${kind.fileQueryType}, which modeler.ts does not declare")
        }
    }

    @Test
    fun `asks a restarted page only for commands its editor routes`() {
        val routed =
            mapOf(
                ModelerKind.BPMN to readTypeScriptStringArray("miragon.bpmnEditorCommands", "BPMN_EDITOR_COMMAND_TYPES"),
                ModelerKind.DMN to readTypeScriptStringArray("miragon.dmnEditorCommands", "DMN_EDITOR_COMMAND_TYPES"),
            )

        ModelerKind.entries.forEach { kind ->
            val unrouted = requestedTypes(kind).filterNot { it in routed.getValue(kind) }

            assertEquals(emptyList<String>(), unrouted, "$kind asks for commands its editor does not route")
        }
    }

    @Test
    fun `asks a restarted page for its settings before its file`() {
        ModelerKind.entries.forEach { kind ->
            val types = requestedTypes(kind)

            assertEquals(
                true,
                types.indexOfFirst { it.endsWith("ModelerSettingCommand") } in 0 until types.indexOfFirst { it.endsWith("FileCommand") },
                "$kind asks for $types",
            )
        }
    }
}
