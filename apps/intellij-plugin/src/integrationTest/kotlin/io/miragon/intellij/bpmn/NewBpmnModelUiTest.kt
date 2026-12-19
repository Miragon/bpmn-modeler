package io.miragon.intellij.bpmn

import com.intellij.driver.client.Driver
import com.intellij.driver.sdk.invokeAction
import com.intellij.driver.sdk.openFile
import com.intellij.driver.sdk.ui.components.elements.dialog
import com.intellij.driver.sdk.ui.components.elements.list
import com.intellij.driver.sdk.ui.components.elements.popup
import com.intellij.driver.sdk.ui.ui
import com.intellij.driver.sdk.waitFor
import com.intellij.driver.sdk.waitForIndicators
import com.intellij.ide.starter.driver.engine.runIdeWithDriver
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import java.nio.file.Files
import kotlin.io.path.createFile
import kotlin.io.path.readText
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds

/**
 * An empty BPMN file asks for its execution platform. A modal dialog that opens
 * over that picker, as Git's "Add File to Git" does after a new file, must not
 * take the choice away: once the dialog is closed the picker is back.
 *
 * Git's dialog opens before or after the picker depending on how fast the editor
 * page loads, so the test opens the IDE's Settings dialog over the picker instead.
 */
class NewBpmnModelUiTest {
    @Test
    fun `lets the user pick the platform after a modal dialog covered the picker`() {
        val project = Files.createTempDirectory("new-bpmn-model-")
        val diagram = project.resolve(DIAGRAM).createFile()

        ideWithPlugin("pickerAfterModalDialog", project)
            .runIdeWithDriver()
            .useDriverAndCloseIde {
                waitForIndicators(5.minutes)
                openFile(DIAGRAM, waitForCodeAnalysis = false, isTextEditor = false)
                waitForPicker("the execution platform picker")

                invokeAction("ShowSettings", now = false)
                ui.dialog(title = "Settings") { pressButton("Cancel") }

                waitForPicker("the execution platform picker back after the dialog closed")
                ui.popup().list().clickItem(CAMUNDA_8)
                waitFor("the diagram to carry the Camunda 8 platform", 60.seconds) {
                    diagram.readText().contains(CAMUNDA_8_PLATFORM)
                }
            }
    }

    private fun Driver.waitForPicker(description: String) {
        waitFor(description, 2.minutes) {
            // The popup can close between finding it and reading its rows.
            runCatching { ui.popup().present() && ui.popup().list().items.contains(CAMUNDA_8) }.getOrDefault(false)
        }
    }

    companion object {
        private const val DIAGRAM = "diagram.bpmn"
        private const val CAMUNDA_8 = "Camunda 8"
        private const val CAMUNDA_8_PLATFORM = "modeler:executionPlatform=\"Camunda Cloud\""

        @JvmStatic
        @BeforeAll
        fun useResolvedIde() = useGradleResolvedIde()
    }
}
