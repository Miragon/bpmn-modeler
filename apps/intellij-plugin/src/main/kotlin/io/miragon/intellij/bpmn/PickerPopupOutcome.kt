package io.miragon.intellij.bpmn

/** What one single-choice picker does after each popup event. */
internal class PickerPopupOutcome {
    sealed interface Step {
        data class Answer(val selected: List<Int>?) : Step

        data object ShowAgain : Step

        data object Wait : Step
    }

    fun interruptedByDialog() {}

    fun chosen(index: Int): Step = Step.Wait

    fun closed(confirmed: Boolean): Step = Step.Wait

    fun abandoned(): Step = Step.Wait
}
