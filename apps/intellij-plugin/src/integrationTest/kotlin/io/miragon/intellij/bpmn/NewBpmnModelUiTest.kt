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
import com.intellij.ide.starter.di.di
import com.intellij.ide.starter.driver.engine.runIdeWithDriver
import com.intellij.ide.starter.ide.IdeDownloader
import com.intellij.ide.starter.ide.IdeInstaller
import com.intellij.ide.starter.ide.IdeProductProvider
import com.intellij.ide.starter.ide.installer.ExistingIdeInstaller
import com.intellij.ide.starter.ide.installer.IdeInstallerFactory
import com.intellij.ide.starter.models.IdeInfo
import com.intellij.ide.starter.models.TestCase
import com.intellij.ide.starter.plugins.PluginConfigurator
import com.intellij.ide.starter.project.LocalProjectInfo
import com.intellij.ide.starter.runner.Starter
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import org.kodein.di.DI
import org.kodein.di.bindSingleton
import java.nio.file.Files
import java.nio.file.Path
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

        Starter.newContext("pickerAfterModalDialog", TestCase(IdeProductProvider.IU, LocalProjectInfo(project)))
            .apply { PluginConfigurator(this).installPluginFromPath(Path.of(System.getProperty("path.to.build.plugin"))) }
            // Starter pre-sizes JCEF's query pool to 10000, which the editor's browser then builds on
            // the UI thread for minutes; IntelliJ's default, and what the plugin runs with, is none.
            .applyVMOptionsPatch { addSystemProperty("ide.browser.jcef.jsQueryPoolSize", 0) }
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

        /** Runs the IDE Gradle already resolved for this task instead of downloading another copy. */
        @JvmStatic
        @BeforeAll
        fun useGradleResolvedIde() {
            val idePath = Path.of(System.getProperty("miragon.uiTestIdePath"))
            di =
                DI {
                    extend(di)
                    bindSingleton<IdeInstallerFactory>(overrides = true) {
                        object : IdeInstallerFactory() {
                            override fun createInstaller(ideInfo: IdeInfo, downloader: IdeDownloader): IdeInstaller =
                                ExistingIdeInstaller(idePath)
                        }
                    }
                }
        }
    }
}
