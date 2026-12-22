import { describe, expect, it } from "vitest";

import { indexAt, placeIn } from "./listPlace";

const putBack = (list: readonly string[], place: ReturnType<typeof placeIn<string>>) =>
    list.toSpliced(indexAt(list, place!), 0, "M");

describe("the place of a member that left its list", () => {
    it.each([
        ["first", ["M", "A", "B"]],
        ["between two", ["A", "M", "B"]],
        ["last", ["A", "B", "M"]],
        ["alone", ["M"]],
    ])("is given back when it stood %s", (_name, list) => {
        const without = list.filter((member) => member !== "M");

        expect(putBack(without, placeIn(list, "M"))).toEqual(list);
    });

    it.each([
        ["a new member in front", ["New", "A", "B", "C"], ["New", "A", "B", "M", "C"]],
        ["a new member right after its place", ["A", "B", "New", "C"], ["A", "B", "M", "New", "C"]],
        ["a member gone in front", ["B", "C"], ["B", "M", "C"]],
        ["the member before it gone", ["A", "C"], ["A", "M", "C"]],
        ["the member after it gone", ["A", "B"], ["A", "B", "M"]],
        ["only the member after it left, in front", ["C", "X"], ["M", "C", "X"]],
        ["the member before it now in front", ["B", "X", "Y"], ["B", "M", "X", "Y"]],
        ["another order", ["C", "B", "A"], ["C", "B", "M", "A"]],
        ["both neighbours gone", ["A", "X", "Y"], ["A", "X", "M", "Y"]],
        ["both neighbours gone from a shorter list", ["A"], ["A", "M"]],
        ["nothing left", [], ["M"]],
    ])("holds against another writer's %s", (_name, list, expected) => {
        expect(putBack(list, placeIn(["A", "B", "M", "C"], "M"))).toEqual(expected);
    });

    it("stays the first one when another writer put a member in front", () => {
        expect(putBack(["New", "A"], placeIn(["M", "A"], "M"))).toEqual(["M", "New", "A"]);
    });

    it("is the end when it stood last and the member before it is gone", () => {
        expect(putBack(["X"], placeIn(["A", "M"], "M"))).toEqual(["X", "M"]);
    });

    it("is none for a member the list lacks", () => {
        expect(placeIn(["A"], "M")).toBeUndefined();
    });
});
