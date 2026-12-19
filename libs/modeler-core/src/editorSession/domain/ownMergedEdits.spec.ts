import { describe, expect, it } from "vitest";

import { type OwnMerge, OwnMergedEdits } from "./ownMergedEdits";

const merge = (revision: number, theirs: string, written: string): OwnMerge => ({
    revision,
    theirs,
    written,
});

describe("OwnMergedEdits", () => {
    it.each<{ case: string; merges: OwnMerge[]; at: [number, string]; own: string | undefined }>([
        { case: "knows none before a merge", merges: [], at: [1, "P"], own: undefined },
        {
            case: "answers the merged text for an edit made on the text it merged into",
            merges: [merge(1, "P", "M")],
            at: [1, "P"],
            own: "M",
        },
        {
            case: "answers it whatever the line endings of the edit's base",
            merges: [merge(1, "P\nQ", "M")],
            at: [1, "P\r\nQ"],
            own: "M",
        },
        {
            case: "answers the last of merges that each merged into the one before",
            merges: [merge(1, "P", "M"), merge(2, "M", "N")],
            at: [1, "P"],
            own: "N",
        },
        {
            case: "answers the last of three merges that each merged into the one before",
            merges: [merge(1, "P", "M"), merge(2, "M", "N"), merge(3, "N", "O")],
            at: [1, "P"],
            own: "O",
        },
        {
            case: "answers none past a merge into the same text at a later revision",
            merges: [merge(1, "P", "M"), merge(3, "M", "N")],
            at: [1, "P"],
            own: undefined,
        },
        {
            case: "answers none for an edit made at another revision",
            merges: [merge(1, "P", "M")],
            at: [0, "P"],
            own: undefined,
        },
        {
            case: "answers none for an edit made on another text at that revision",
            merges: [merge(1, "P", "M")],
            at: [1, "S"],
            own: undefined,
        },
        {
            case: "answers none past a merge into a text an outside change made",
            merges: [merge(1, "P", "M"), merge(3, "Q", "N")],
            at: [1, "P"],
            own: undefined,
        },
        {
            case: "starts again from a merge into a text an outside change made",
            merges: [merge(1, "P", "M"), merge(3, "Q", "N")],
            at: [3, "Q"],
            own: "N",
        },
        {
            case: "starts again from a merge at the next revision into another text",
            merges: [merge(1, "P", "M"), merge(2, "R", "N")],
            at: [2, "R"],
            own: "N",
        },
    ])("$case", ({ merges, at: [revision, base], own }) => {
        const edits = new OwnMergedEdits();
        for (const done of merges) edits.merged(done);

        expect(edits.ownTextOn(revision, base)).toBe(own);
    });
});
