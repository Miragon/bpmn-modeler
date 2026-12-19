package io.miragon.intellij.bpmn

import com.intellij.driver.sdk.openFile
import com.intellij.driver.sdk.waitFor
import com.intellij.driver.sdk.waitForIndicators
import com.intellij.ide.starter.driver.engine.runIdeWithDriver
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import java.nio.file.Files
import kotlin.io.path.createFile
import kotlin.io.path.readText
import kotlin.time.Duration.Companion.minutes

/**
 * An empty `.dmn` file opens in the DMN modeler, not in the plain text editor: the
 * page the plugin serves boots in the IDE's browser, asks the core for its file
 * through the bridge, and the core writes the decision table scaffold into it.
 */
class NewDmnModelUiTest {
    @Test
    fun `opens an empty decision in the modeler, which scaffolds it`() {
        val project = Files.createTempDirectory("new-dmn-model-")
        val decision = project.resolve(DECISION).createFile()

        ideWithPlugin("emptyDmnOpensInTheModeler", project)
            .runIdeWithDriver()
            .useDriverAndCloseIde {
                waitForIndicators(5.minutes)
                openFile(DECISION, waitForCodeAnalysis = false, isTextEditor = false)

                waitFor("the modeler to write the decision table scaffold into the file", 3.minutes) {
                    decision.readText().contains("<decisionTable")
                }
            }
    }

    companion object {
        private const val DECISION = "decision.dmn"

        @JvmStatic
        @BeforeAll
        fun useResolvedIde() = useGradleResolvedIde()
    }
}
