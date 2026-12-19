package io.miragon.intellij.bpmn

import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.CommonDataKeys
import com.intellij.openapi.command.WriteCommandAction
import com.intellij.openapi.fileChooser.FileChooserFactory
import com.intellij.openapi.fileChooser.FileSaverDescriptor
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.project.Project
import com.intellij.openapi.project.guessProjectDir
import com.intellij.openapi.vfs.VfsUtil
import com.intellij.openapi.vfs.VirtualFile
import java.io.IOException

/** The save dialog's text; NewModelFileDialogTest holds each action's to the core's `newModelFilePrompt`. */
internal data class NewModelFileDialog(
    val title: String,
    val description: String,
    val extension: String,
)

/**
 * Shared "create a new model file and open it" flow behind the New BPMN / New DMN
 * actions. Both prompt for a save target the same way and create an empty file, so
 * the save-dialog + VFS-create + open sequence lives here once.
 */
internal object NewModelSupport {
    /**
     * Prompts for a save location, creates the file empty, and opens it. Empty is
     * deliberate: the core's `display()` empty branch then scaffolds it (a BPMN file
     * through the engine picker, a DMN file with a decision table), keeping the
     * engine list and scaffold XML single-sourced in the core.
     *
     * @param defaultName pre-filled name in the save dialog (extension appended if
     *   the user drops it).
     */
    fun createModelFile(
        event: AnActionEvent,
        dialog: NewModelFileDialog,
        defaultName: String,
    ) {
        val project = event.project ?: return
        val extension = dialog.extension
        val descriptor = FileSaverDescriptor(dialog.title, dialog.description, extension)
        val wrapper =
            FileChooserFactory.getInstance()
                .createSaveFileDialog(descriptor, project)
                .save(defaultDir(event, project), defaultName)
                ?: return // user cancelled the dialog

        val target = wrapper.file
        val name =
            if (target.name.endsWith(".$extension", ignoreCase = true)) target.name
            else "${target.name}.$extension"

        val created =
            WriteCommandAction.writeCommandAction(project).compute<VirtualFile, IOException> {
                val parent =
                    VfsUtil.createDirectoryIfMissing(target.parentFile.path)
                        ?: throw IOException("Could not resolve the target directory: ${target.parentFile.path}")
                val file = parent.findChild(name) ?: parent.createChildData(NewModelSupport, name)
                file
            }
        FileEditorManager.getInstance(project).openFile(created, true)
    }

    /**
     * The directory the save dialog opens in: the selected item's folder when
     * invoked from the Project view, else the project root.
     */
    private fun defaultDir(event: AnActionEvent, project: Project): VirtualFile? {
        val context = event.getData(CommonDataKeys.VIRTUAL_FILE) ?: return project.guessProjectDir()
        return if (context.isDirectory) context else context.parent
    }
}
