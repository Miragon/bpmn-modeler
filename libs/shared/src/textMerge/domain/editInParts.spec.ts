import { describe, expect, it } from "vitest";

import { editInParts, MAX_UNITS_TRIED, type PartTrial } from "./editInParts";

type Names = Readonly<Record<string, string>>;

const process = (names: Names) =>
    [
        '<definitions id="Definitions_1">',
        '  <process id="Process_1">',
        ...Object.entries(names).map(([id, name]) => `    <task id="${id}" name="${name}" />`),
        "  </process>",
        "</definitions>",
    ].join("\n");
const BASE = { A: "a", B: "b", C: "c" };

/** Plays the search, each trial refused as `refuse` answers the tasks it edits. */
function search(
    ours: Names,
    refuse: (edited: string, trial: PartTrial) => string | undefined,
    {
        base = BASE,
        theirs = {},
        whole = "sameLines",
    }: { base?: Names; theirs?: Names; whole?: string } = {},
) {
    const changed = Object.fromEntries(Object.keys(base).map((id) => [id, "peer"]));
    const trials = editInParts<string>(
        {
            base: process(base),
            ours: process({ ...base, ...ours }),
            theirs: process({ ...changed, ...theirs }),
        },
        whole,
    );
    const tried: string[] = [];
    let step = trials.next();
    while (!step.done) {
        const edited = editedIn(step.value.sides.ours);
        tried.push(`${edited}${step.value.gated ? " gated" : ""}`);
        step = trials.next(refuse(edited, step.value));
    }
    const { kept, dropped, refusal } = step.value ?? {};
    return {
        tried,
        found: step.value && { kept: editedIn(kept!), dropped: editedIn(dropped!), refusal },
    };
}
const editedIn = (text: string) =>
    [...text.matchAll(/id="(\w+)" name="ours"/g)].map(([, id]) => id).join(" ");

const ALL = { A: "ours", B: "ours", C: "ours" };

describe("editInParts", () => {
    it("tries each unit by its text, then the rest through the gate", () => {
        expect(search(ALL, (edited) => (edited === "B" ? "sameLines" : undefined))).toEqual({
            tried: ["A", "B", "C", "A C gated"],
            found: { kept: "A C", dropped: "B", refusal: "sameLines" },
        });
    });

    it("says which trials merge one unit and which the rest", () => {
        const parts: string[] = [];
        search(ALL, (edited, { part, gated }) => {
            parts.push(`${edited} ${part}`);
            return edited === "A" || (gated && edited.includes("B")) ? "sameLines" : undefined;
        });

        expect(parts).toEqual([
            "A unit",
            "B unit",
            "C unit",
            "B C rest",
            "B unit",
            "C unit",
            "C rest",
        ]);
    });

    it("tries the units through the gate where no text clashes", () => {
        const refuse = (edited: string, { gated }: PartTrial) =>
            gated && edited.includes("B") ? "invalidMerge" : undefined;

        expect(search(ALL, refuse)).toEqual({
            tried: ["A", "B", "C", "A gated", "B gated", "C gated", "A C gated"],
            found: { kept: "A C", dropped: "B", refusal: "invalidMerge" },
        });
    });

    it("tries the rest through the gate unit by unit where it is refused, and names the first refusal", () => {
        const refuse = (edited: string, { gated }: PartTrial) =>
            edited === "A"
                ? "sameLines"
                : gated && edited.includes("B")
                  ? "invalidMerge"
                  : undefined;

        expect(search(ALL, refuse)).toEqual({
            tried: ["A", "B", "C", "B C gated", "B gated", "C gated", "C gated"],
            found: { kept: "C", dropped: "A B", refusal: "sameLines" },
        });
    });

    it.each<[string, Names, (edited: string) => string | undefined]>([
        ["the edit is one unit", { A: "ours" }, () => "sameLines"],
        ["each unit is refused", ALL, () => "sameLines"],
        [
            "the units are only refused together",
            ALL,
            (edited) => (edited.includes(" ") ? "invalidMerge" : undefined),
        ],
        [
            "the rest is refused though its units are not",
            ALL,
            (edited) => (edited === "A" || edited.includes(" ") ? "sameLines" : undefined),
        ],
    ])("keeps nothing where %s", (_name, ours, refuse) => {
        expect(search(ours, refuse).found).toBeUndefined();
    });

    it.each(["lineBound", "unreadableDocument"])(
        "tries nothing for an edit refused for no part of it (%s)",
        (whole) => {
            expect(search(ALL, () => undefined, { whole }).tried).toEqual([]);
        },
    );

    it("tries no unit the document's change cannot clash with", () => {
        const { tried } = search(ALL, (edited) => (edited === "B" ? "sameLines" : undefined), {
            theirs: { A: "a" },
        });

        expect(tried).toEqual(["B", "C", "A C gated"]);
    });

    it("counts a unit past the bound as clashing", () => {
        const ids = Array.from({ length: MAX_UNITS_TRIED + 2 }, (_, at) => `T${at}`);
        const names = (name: string) => Object.fromEntries(ids.map((id) => [id, name]));

        const { tried, found } = search(
            names("ours"),
            (edited) => (edited === "T0" ? "sameLines" : undefined),
            { base: names("base") },
        );

        expect(tried).toHaveLength(MAX_UNITS_TRIED + 1);
        expect(found).toEqual({
            kept: ids.slice(1, MAX_UNITS_TRIED).join(" "),
            dropped: ["T0", ...ids.slice(MAX_UNITS_TRIED)].join(" "),
            refusal: "sameLines",
        });
    });
});
