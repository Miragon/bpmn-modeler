package io.miragon.intellij.bpmn

import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.popup.JBPopup
import com.intellij.openapi.ui.popup.JBPopupFactory
import com.intellij.openapi.ui.popup.JBPopupListener
import com.intellij.openapi.ui.popup.LightweightWindowEvent
import com.intellij.ui.ColoredListCellRenderer
import com.intellij.ui.SimpleTextAttributes
import io.miragon.intellij.bpmn.PickerPopupOutcome.Step
import java.awt.AWTEvent
import java.awt.Dialog
import java.awt.Toolkit
import java.awt.event.AWTEventListener
import java.awt.event.WindowEvent
import javax.swing.JList

/**
 * Renders the core's `PickerPort` as a native list popup (`JBPopup`), or as a
 * [PickManyDialog] when the core asks for several items. The host owns only the
 * UI: it shows the items the core supplied and reports back the chosen indices,
 * or `null` when the user dismissed the chooser.
 *
 * The caller decides what a dismissal means (for the core's prompts, the core),
 * so this object is deliberately domain-agnostic — it never maps a choice to an
 * engine, scope, or path, only to the index the core handed it.
 */
object HostPicker {
    /** One offered row, carrying its original index so callbacks can report it. */
    data class PickItem(val index: Int, val label: String, val description: String?)

    /**
     * Shows the chooser centered in the project window and invokes [onResult]
     * exactly once: the chosen indices on confirmation, or `null` on dismissal.
     * Must be called on the EDT. With [canPickMany] it shows a modal
     * [PickManyDialog] and returns once the user closed it.
     */
    fun show(
        project: Project,
        title: String?,
        placeholder: String,
        canPickMany: Boolean,
        items: List<PickItem>,
        onResult: (List<Int>?) -> Unit,
    ) {
        if (canPickMany) {
            onResult(PickManyDialog(project, title, placeholder, items).ask())
            return
        }
        SingleChoicePopup(project, title ?: placeholder, items, onResult).show()
    }
}

/**
 * One single choice, shown as a list popup until [PickerPopupOutcome] answers.
 *
 * Confirm and cancel are told apart by [LightweightWindowEvent.isOk], not by
 * callback ordering: on the OK path `AbstractPopup.closeOk` fires `onClosed`
 * before the item-chosen callback, which runs from the popup's deferred final
 * runnable.
 */
private class SingleChoicePopup(
    private val project: Project,
    private val title: String,
    private val items: List<HostPicker.PickItem>,
    private val onResult: (List<Int>?) -> Unit,
) {
    private val outcome = PickerPopupOutcome()

    // A dialog enters its modality before its window shows, and the popup can close in
    // between (the IDE frame loses activation), so a stricter modality marks the
    // interruption whichever way the popup closed. A popup shown again waits in this
    // modality, so it returns only once that dialog has closed.
    private val shownIn = ModalityState.current()

    fun show() {
        val popup = createPopup()
        // Closes a popup the dialog would otherwise leave open but unclickable.
        val dialogWatch = ModalDialogWatch { popup.cancel() }
        popup.addListener(
            object : JBPopupListener {
                override fun onClosed(event: LightweightWindowEvent) {
                    dialogWatch.dispose()
                    val modalDialogStarted = ModalityState.current().dominates(shownIn)
                    act(outcome.closed(confirmed = event.isOk, modalDialogStarted = modalDialogStarted))
                }
            },
        )
        popup.showCenteredInCurrentWindow(project)
    }

    private fun act(step: Step) {
        when (step) {
            is Step.Answer -> onResult(step.selected)
            Step.ShowAgain ->
                ApplicationManager.getApplication().invokeLater(
                    { if (project.isDisposed) act(outcome.abandoned()) else show() },
                    shownIn,
                )
            Step.Wait -> Unit
        }
    }

    private fun createPopup(): JBPopup =
        JBPopupFactory.getInstance()
            .createPopupChooserBuilder(items)
            .setTitle(title)
            .setRenderer(
                object : ColoredListCellRenderer<HostPicker.PickItem>() {
                    override fun customizeCellRenderer(
                        list: JList<out HostPicker.PickItem>,
                        value: HostPicker.PickItem,
                        index: Int,
                        selected: Boolean,
                        hasFocus: Boolean,
                    ) {
                        append(value.label)
                        // The detail (full path, extension) disambiguates rows
                        // that share a basename; greyed so the label stays primary.
                        value.description?.let {
                            append("  $it", SimpleTextAttributes.GRAYED_ATTRIBUTES)
                        }
                    }
                },
            )
            .setItemChosenCallback { item -> act(outcome.chosen(item.index)) }
            .createPopup()
}

/** Calls [onModalDialogOpened] when any modal dialog opens, until [dispose]. */
private class ModalDialogWatch(private val onModalDialogOpened: () -> Unit) {
    private val listener =
        AWTEventListener { event ->
            if (event.id == WindowEvent.WINDOW_OPENED && (event.source as? Dialog)?.isModal == true) {
                onModalDialogOpened()
            }
        }

    init {
        Toolkit.getDefaultToolkit().addAWTEventListener(listener, AWTEvent.WINDOW_EVENT_MASK)
    }

    fun dispose() {
        Toolkit.getDefaultToolkit().removeAWTEventListener(listener)
    }
}
