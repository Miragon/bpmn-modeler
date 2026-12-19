package io.miragon.intellij.bpmn

import io.miragon.intellij.bpmn.PickerPopupOutcome.Step
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class PickerPopupOutcomeTest {
    @Test
    fun `answers the chosen row once the popup closed on it`() {
        val outcome = PickerPopupOutcome()

        assertEquals(Step.Wait, outcome.closed(confirmed = true, modalDialogStarted = false))
        assertEquals(Step.Answer(listOf(2)), outcome.chosen(2))
    }

    @Test
    fun `answers a dismissal when the user closes the popup without a choice`() {
        val outcome = PickerPopupOutcome()

        assertEquals(Step.Answer(null), outcome.closed(confirmed = false, modalDialogStarted = false))
    }

    @Test
    fun `shows the popup again instead of answering when a modal dialog started since it was shown`() {
        val outcome = PickerPopupOutcome()

        assertEquals(Step.ShowAgain, outcome.closed(confirmed = false, modalDialogStarted = true))
    }

    @Test
    fun `answers the choice made in the popup shown again after an interruption`() {
        val outcome = PickerPopupOutcome()
        outcome.closed(confirmed = false, modalDialogStarted = true)

        assertEquals(Step.Wait, outcome.closed(confirmed = true, modalDialogStarted = false))
        assertEquals(Step.Answer(listOf(0)), outcome.chosen(0))
    }

    @Test
    fun `answers a dismissal of the popup shown again after an interruption`() {
        val outcome = PickerPopupOutcome()
        outcome.closed(confirmed = false, modalDialogStarted = true)

        assertEquals(Step.Answer(null), outcome.closed(confirmed = false, modalDialogStarted = false))
    }

    @Test
    fun `answers a dismissal when the popup cannot be shown again`() {
        val outcome = PickerPopupOutcome()
        outcome.closed(confirmed = false, modalDialogStarted = true)

        assertEquals(Step.Answer(null), outcome.abandoned())
    }

    @Test
    fun `answers only once`() {
        val outcome = PickerPopupOutcome()
        outcome.chosen(1)

        assertEquals(Step.Wait, outcome.chosen(0))
        assertEquals(Step.Wait, outcome.closed(confirmed = false, modalDialogStarted = false))
        assertEquals(Step.Wait, outcome.closed(confirmed = false, modalDialogStarted = true))
        assertEquals(Step.Wait, outcome.abandoned())
    }
}
