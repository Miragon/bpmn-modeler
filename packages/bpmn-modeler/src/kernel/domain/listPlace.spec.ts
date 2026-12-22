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

    describe("beside a neighbour another writer replaced", () => {
        const element = (id?: string) => ({ $type: "bpmn:Task", $descriptor: {}, id });
        const [A, B, M, C] = ["A", "B", "M", "C"].map(element);
        const place = placeIn([A, B, M, C], M)!;

        it.each([
            ["the one before it", [element("New"), A, element("B"), element("X")], 3],
            ["the one after it", [element("New"), element("C"), element("X")], 1],
            ["the untouched one after it first", [A, C, element("X"), element("B")], 1],
            ["neither among elements without an id", [element("New"), element(), element()], 2],
        ])("finds %s by its id", (_name, list, index) => {
            expect(indexAt(list, place)).toBe(index);
        });

        it("takes the neighbour itself over another one with its id", () => {
            expect(indexAt([element("B"), A, B], place)).toBe(3);
        });

        it("takes no two elements without an id for one another", () => {
            const [first, second] = [element(), element()];
            const nameless = placeIn([A, B, first, second], second)!;
            expect(indexAt([element(), A, B, C], nameless)).toBe(3);
        });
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
