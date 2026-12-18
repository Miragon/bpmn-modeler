import { describe, expect, it } from "vitest";

import { carriedLocalEdits, type CarriedLocal } from "./carriedEdits";

const local = (
    name: string,
    historyFrom: number,
    kind: string,
    target: string,
): CarriedLocal & { name: string } => ({
    name,
    historyFrom,
    effect: { edit: { kind, target }, writes: [{ id: target, fact: "di.bounds" }] },
});

// 0 opened, 1 the page's write (the base), 2 a peer's change, 3 the merged write.
const HISTORY = [{ text: "opened" }, { text: "base" }, { text: "theirs" }, { text: "merged" }];
const FLOW_ENDS = new Map([["Flow_1", { source: "Task_1", target: "End_2" }]]);

function carried(
    locals: ReadonlyArray<CarriedLocal & { name: string }>,
    overrides: Partial<Parameters<typeof carriedLocalEdits>[0]> = {},
) {
    const result = carriedLocalEdits({
        history: HISTORY,
        writeIndex: 3,
        base: "base",
        ourChanged: new Set(["End_2", "Flow_1"]),
        theirMoved: new Set(),
        flowEnds: FLOW_ENDS,
        locals,
        ...overrides,
    });
    return "edits" in result
        ? result.edits.map((edit) => (edit as CarriedLocal & { name: string }).name)
        : result;
}

describe("carriedLocalEdits", () => {
    it("keeps both moves of one element made since the base, though only the last one's end state holds", () => {
        expect(
            carried([local("first", 2, "move", "End_2"), local("second", 3, "move", "End_2")]),
        ).toEqual(["first", "second"]);
    });

    it.each([
        ["already in the base", 1],
        ["made after the merged write", 4],
    ])("leaves out an edit %s", (_, historyFrom) => {
        expect(carried([local("edit", historyFrom, "move", "End_2")])).toEqual([]);
    });

    it("leaves out an edit whose elements the page's text does not change, as one an import covered", () => {
        expect(carried([local("lost", 2, "move", "Task_1")])).toEqual([]);
    });

    it("finds a base the page wrote that the host merged rather than took", () => {
        const history = [
            { text: "opened" },
            { text: "theirs" },
            { text: "first merge", sides: { ours: "page" } },
            { text: "merged" },
        ];

        expect(
            carried([local("before", 2, "move", "End_2"), local("after", 3, "move", "End_2")], {
                history,
                base: "page",
            }),
        ).toEqual(["after"]);
    });

    it("judges none where the base is no text the document held before the write", () => {
        expect(carried([local("edit", 2, "move", "End_2")], { base: "unknown" })).toEqual({
            notJudged: "baseNotInHistory",
        });
    });

    it("judges none where a carried bend's flow has an end the peer moved, which bpmn-js plays the other way round", () => {
        expect(
            carried([local("bend", 2, "waypoint", "Flow_1")], { theirMoved: new Set(["End_2"]) }),
        ).toEqual({ notJudged: "bendBeforeMove" });
    });

    it("keeps a carried bend where the peer moved neither end of its flow", () => {
        expect(
            carried([local("bend", 2, "waypoint", "Flow_1")], { theirMoved: new Set(["Task_9"]) }),
        ).toEqual(["bend"]);
    });
});
