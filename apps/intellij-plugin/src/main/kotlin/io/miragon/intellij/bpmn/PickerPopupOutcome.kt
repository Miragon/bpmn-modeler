package io.miragon.intellij.bpmn

/**
 * What one single-choice picker does after each popup event, so the core gets
 * exactly one answer however often the popup is shown.
 *
 * A modal dialog that opens over the popup, such as Git's "Add File" dialog
 * after a new file, closes or blocks it. A popup that closes without a choice
 * after a modal dialog started is shown again once the dialog is gone, rather
 * than answering a dismissal the user never made.
 */
internal class PickerPopupOutcome {
    sealed interface Step {
        data class Answer(val selected: List<Int>?) : Step

        data object ShowAgain : Step

        data object Wait : Step
    }

    private var answered = false

    fun chosen(index: Int): Step = answer(listOf(index))

    /**
     * On a confirmed close the choice follows through [chosen]: the popup
     * reports the item only after it has closed.
     */
    fun closed(confirmed: Boolean, modalDialogStarted: Boolean): Step =
        when {
            confirmed || answered -> Step.Wait
            modalDialogStarted -> Step.ShowAgain
            else -> answer(null)
        }

    fun abandoned(): Step = answer(null)

    private fun answer(selected: List<Int>?): Step {
        if (answered) return Step.Wait
        answered = true
        return Step.Answer(selected)
    }
}
