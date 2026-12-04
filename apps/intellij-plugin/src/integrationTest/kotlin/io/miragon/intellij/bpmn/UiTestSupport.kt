package io.miragon.intellij.bpmn

import com.intellij.ide.starter.di.di
import com.intellij.ide.starter.ide.IdeDownloader
import com.intellij.ide.starter.ide.IdeInstaller
import com.intellij.ide.starter.ide.IdeProductProvider
import com.intellij.ide.starter.ide.installer.ExistingIdeInstaller
import com.intellij.ide.starter.ide.installer.IdeInstallerFactory
import com.intellij.ide.starter.models.IdeInfo
import com.intellij.ide.starter.models.TestCase
import com.intellij.ide.starter.plugins.PluginConfigurator
import com.intellij.ide.starter.project.LocalProjectInfo
import com.intellij.ide.starter.ide.IDETestContext
import com.intellij.ide.starter.runner.Starter
import org.kodein.di.DI
import org.kodein.di.bindSingleton
import java.nio.file.Path

/** Runs the IDE Gradle already resolved for this task instead of downloading another copy. */
internal fun useGradleResolvedIde() {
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

/** A context for an IDE with the built plugin installed, opening [project]. */
internal fun ideWithPlugin(name: String, project: Path): IDETestContext =
    Starter.newContext(name, TestCase(IdeProductProvider.IU, LocalProjectInfo(project)))
        .apply { PluginConfigurator(this).installPluginFromPath(Path.of(System.getProperty("path.to.build.plugin"))) }
        // Starter pre-sizes JCEF's query pool to 10000, which the editor's browser then builds on
        // the UI thread for minutes; IntelliJ's default, and what the plugin runs with, is none.
        .applyVMOptionsPatch { addSystemProperty("ide.browser.jcef.jsQueryPoolSize", 0) }
