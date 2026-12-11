import { describe, expect, it } from "vitest";

import { type BlankTextOpening, TabTextHistory } from "./tabTextHistory";

const MODEL = "<bpmn:definitions />";
const CONFLICT = "<<<<<<< HEAD\n<bpmn:definitions />\n=======\n";

type Step = { received: string } | "edited" | "newModelShown";

describe("TabTextHistory", () => {
    it.each<{ case: string; editable?: false; steps: Step[]; opens: BlankTextOpening }>([
        { case: "a new file in an editable tab", steps: [], opens: "newModel" },
        {
            case: "blank texts only",
            steps: [{ received: "" }, { received: " \n" }],
            opens: "newModel",
        },
        {
            case: "a blank text again before anyone modelled",
            steps: [{ received: "" }, "newModelShown", { received: "\n" }],
            opens: "keepNewModel",
        },
        { case: "a model", steps: [{ received: MODEL }], opens: "emptiedDocument" },
        {
            case: "a text it could not read",
            steps: [{ received: CONFLICT }],
            opens: "emptiedDocument",
        },
        {
            case: "a new model, then a text it could not read",
            steps: [{ received: "" }, "newModelShown", { received: CONFLICT }],
            opens: "emptiedDocument",
        },
        {
            case: "a new model the user edited",
            steps: [{ received: "" }, "newModelShown", "edited"],
            opens: "emptiedDocument",
        },
        {
            case: "nothing, in a read-only tab, which starts no model",
            editable: false,
            steps: [],
            opens: "emptiedDocument",
        },
        {
            case: "a model, in a read-only tab",
            editable: false,
            steps: [{ received: MODEL }],
            opens: "emptiedDocument",
        },
    ])("after $case, a blank text opens: $opens", ({ editable = true, steps, opens }) => {
        const history = new TabTextHistory(editable);

        steps.forEach((step) => {
            if (step === "edited") history.edited();
            else if (step === "newModelShown") history.newModelShown();
            else history.textReceived(step.received);
        });

        expect(history.blankTextOpens()).toBe(opens);
    });
});
