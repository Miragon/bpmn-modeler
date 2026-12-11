import { describe, expect, it } from "vitest";

import { type BlankTextOpening, blankTextOpens } from "./blankText";

describe("blankTextOpens", () => {
    it.each<{
        name: string;
        tab: Parameters<typeof blankTextOpens>[0];
        opens: BlankTextOpening;
    }>([
        {
            name: "a new file in an editable tab",
            tab: { editable: true, heldModel: false, showsNewModel: false },
            opens: "newModel",
        },
        {
            name: "a blank text again before anyone modelled",
            tab: { editable: true, heldModel: false, showsNewModel: true },
            opens: "keepNewModel",
        },
        {
            name: "a document that held a model",
            tab: { editable: true, heldModel: true, showsNewModel: false },
            opens: "emptiedDocument",
        },
        {
            name: "a new model the user edited",
            tab: { editable: true, heldModel: true, showsNewModel: true },
            opens: "emptiedDocument",
        },
        {
            name: "a read-only tab, which starts no model",
            tab: { editable: false, heldModel: false, showsNewModel: false },
            opens: "emptiedDocument",
        },
        {
            name: "a read-only tab that held a model",
            tab: { editable: false, heldModel: true, showsNewModel: false },
            opens: "emptiedDocument",
        },
    ])("$name: $opens", ({ tab, opens }) => {
        expect(blankTextOpens(tab)).toBe(opens);
    });
});
