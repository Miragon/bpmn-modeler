package io.miragon.intellij.bpmn

/**
 * What one single-choice picker does after each popup event, so the core gets
 * exactly one answer however often the popup is shown.
 *
 * A modal dialog that opens over the popup, such as Git's "Add File" dialog
 * after a new file, blocks the popup's input. The popup then closes as
 * interrupted and shows again once the dialog is gone, rather than answering a
 * dismissal the user never made.
 */
internal class PickerPopupOutcome {
    sealed interface Step {
        data class Answer(val selected: List<Int>?) : Step

        data object ShowAgain : Step

        data object Wait : Step
    }

    private var answered = false
    private var interrupted = false

    fun interruptedByDialog() {
        interrupted = true
    }

    fun chosen(index: Int): Step = answer(listOf(index))

    /**
     * On a confirmed close the choice follows through [chosen]: the popup
     * reports the item only after it has closed.
     */
    fun closed(confirmed: Boolean): Step =
        when {
            confirmed || answered -> Step.Wait
            interrupted -> {
                interrupted = false
                Step.ShowAgain
            }
            else -> answer(null)
        }

    fun abandoned(): Step = answer(null)

    private fun answer(selected: List<Int>?): Step {
        if (answered) return Step.Wait
        answered = true
        return Step.Answer(selected)
    }
}
