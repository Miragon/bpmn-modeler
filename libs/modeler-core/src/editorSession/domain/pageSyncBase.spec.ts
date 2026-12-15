import { describe, expect, it } from "vitest";

import { PageEdit, PageSyncBase } from "./pageSyncBase";

const sync = (revision: number, content: string, baseContent?: string): PageEdit => ({
    via: "sync",
    revision,
    content,
    baseContent,
});

const save = (revision: number, content: string, baseContent?: string): PageEdit => ({
    via: "save",
    revision,
    content,
    baseContent,
});

const LARGE = "x".repeat(9_000_000);

describe("PageSyncBase", () => {
    it.each([
        {
            case: "nothing before an edit that carries no base",
            before: [],
            edit: sync(1, "e"),
            base: undefined,
        },
        {
            case: "the base the edit carries",
            before: [],
            edit: sync(1, "e", "imported"),
            base: "imported",
        },
        {
            case: "the content of the sync before at the same revision",
            before: [sync(1, "first", "imported")],
            edit: sync(1, "e"),
            base: "first",
        },
        {
            case: "the content of the last of several syncs",
            before: [sync(1, "first", "imported"), sync(1, "second")],
            edit: sync(1, "e"),
            base: "second",
        },
        {
            case: "the base the edit carries over the sync before, after the page imported again",
            before: [sync(1, "first", "imported")],
            edit: sync(1, "e", "imported again"),
            base: "imported again",
        },
        {
            case: "nothing at a revision no sync was made at",
            before: [sync(1, "first", "imported")],
            edit: sync(2, "e"),
            base: undefined,
        },
        {
            case: "nothing at an older revision than the last sync's",
            before: [sync(1, "first", "imported"), sync(2, "second", "imported 2")],
            edit: sync(1, "e"),
            base: undefined,
        },
        {
            case: "the content of a save's flush after the sync before it",
            before: [sync(1, "first", "imported"), save(1, "flushed")],
            edit: sync(1, "e"),
            base: "flushed",
        },
        {
            case: "the content of a save's flush that carried the import the next sync carries again",
            before: [save(1, "flushed", "imported")],
            edit: sync(1, "e", "imported"),
            base: "flushed",
        },
        {
            case: "the content of a save's flush that carried the import, for a sync that carries none",
            before: [save(1, "flushed", "imported")],
            edit: sync(1, "e"),
            base: "flushed",
        },
        {
            case: "the content of the last of several edits made on the import the edit carries",
            before: [save(1, "flushed", "imported"), sync(1, "first"), save(1, "flushed again")],
            edit: sync(1, "e", "imported"),
            base: "flushed again",
        },
        {
            case: "the content of the sync before for a save's flush that carries the import that sync carried",
            before: [sync(1, "first", "imported")],
            edit: save(1, "flushed", "imported"),
            base: "first",
        },
        {
            case: "the sync's content for a save's flush that carries none",
            before: [sync(1, "first", "imported")],
            edit: save(1, "flushed"),
            base: "first",
        },
        {
            case: "the base the edit carries over an edit made on another import at its revision",
            before: [save(1, "flushed", "imported")],
            edit: sync(1, "e", "imported again"),
            base: "imported again",
        },
        {
            case: "the base the edit carries over an edit made on no known import",
            before: [sync(1, "first")],
            edit: sync(1, "e", "imported"),
            base: "imported",
        },
        {
            case: "the base the edit carries at a revision other than the one its import was carried at",
            before: [sync(1, "first", "imported"), sync(2, "second")],
            edit: sync(2, "e", "imported"),
            base: "imported",
        },
        {
            case: "the base the edit carries at a newer revision than the last edit's",
            before: [save(1, "flushed", "imported")],
            edit: sync(2, "e", "imported"),
            base: "imported",
        },
        {
            case: "a text of any length",
            before: [sync(1, LARGE, "imported")],
            edit: sync(1, "e"),
            base: LARGE,
        },
    ])("answers $case", ({ before, edit, base }) => {
        const bases = new PageSyncBase();
        before.forEach((processed) => bases.processed(processed));

        expect(bases.baseOf(edit)).toBe(base);
    });
});
