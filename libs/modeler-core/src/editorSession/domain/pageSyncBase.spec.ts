import { describe, expect, it } from "vitest";

import { DocumentSyncOutcome } from "./documentWrite";
import { PageEdit, PageSyncBase } from "./pageSyncBase";

interface Processed {
    readonly edit: PageEdit;
    readonly outcome: DocumentSyncOutcome;
}

const at = (revision: number, content: string, baseContent?: string): PageEdit => ({
    revision,
    content,
    baseContent,
});

const sync = (
    revision: number,
    content: string,
    baseContent?: string,
    outcome: DocumentSyncOutcome = "applied",
): Processed => ({ edit: at(revision, content, baseContent), outcome });

// A save's flush exports the canvas as a sync does, so it is the same edit to the slot.
const save = sync;

const refused = (revision: number, content: string, baseContent?: string): Processed =>
    sync(revision, content, baseContent, "refused");

const LARGE = "x".repeat(9_000_000);

describe("PageSyncBase", () => {
    it.each([
        {
            case: "nothing before an edit that carries no base",
            before: [],
            edit: at(1, "e"),
            base: undefined,
        },
        {
            case: "the base the edit carries",
            before: [],
            edit: at(1, "e", "imported"),
            base: "imported",
        },
        {
            case: "the content of the sync before at the same revision",
            before: [sync(1, "first", "imported")],
            edit: at(1, "e"),
            base: "first",
        },
        {
            case: "the content of the last of several syncs",
            before: [sync(1, "first", "imported"), sync(1, "second")],
            edit: at(1, "e"),
            base: "second",
        },
        {
            case: "the base the edit carries over the sync before, after the page imported again",
            before: [sync(1, "first", "imported")],
            edit: at(1, "e", "imported again"),
            base: "imported again",
        },
        {
            case: "nothing at a revision no sync was made at",
            before: [sync(1, "first", "imported")],
            edit: at(2, "e"),
            base: undefined,
        },
        {
            case: "nothing at an older revision than the last sync's",
            before: [sync(1, "first", "imported"), sync(2, "second", "imported 2")],
            edit: at(1, "e"),
            base: undefined,
        },
        {
            case: "the content of a save's flush after the sync before it",
            before: [sync(1, "first", "imported"), save(1, "flushed")],
            edit: at(1, "e"),
            base: "flushed",
        },
        {
            case: "the content of a save's flush that carried the import the next sync carries again",
            before: [save(1, "flushed", "imported")],
            edit: at(1, "e", "imported"),
            base: "flushed",
        },
        {
            case: "the content of a save's flush that carried the import, for a sync that carries none",
            before: [save(1, "flushed", "imported")],
            edit: at(1, "e"),
            base: "flushed",
        },
        {
            case: "the content of the last of several edits made on the import the edit carries",
            before: [save(1, "flushed", "imported"), sync(1, "first"), save(1, "flushed again")],
            edit: at(1, "e", "imported"),
            base: "flushed again",
        },
        {
            case: "the content of the sync before for a save's flush that carries the import that sync carried",
            before: [sync(1, "first", "imported")],
            edit: at(1, "flushed", "imported"),
            base: "first",
        },
        {
            case: "the sync's content for a save's flush that carries none",
            before: [sync(1, "first", "imported")],
            edit: at(1, "flushed"),
            base: "first",
        },
        {
            case: "the base the edit carries over an edit made on another import at its revision",
            before: [save(1, "flushed", "imported")],
            edit: at(1, "e", "imported again"),
            base: "imported again",
        },
        {
            case: "the base the edit carries over an edit made on no known import",
            before: [sync(1, "first")],
            edit: at(1, "e", "imported"),
            base: "imported",
        },
        {
            case: "the base the edit carries at a revision other than the one its import was carried at",
            before: [sync(1, "first", "imported"), sync(2, "second")],
            edit: at(2, "e", "imported"),
            base: "imported",
        },
        {
            case: "the base the edit carries at a newer revision than the last edit's",
            before: [save(1, "flushed", "imported")],
            edit: at(2, "e", "imported"),
            base: "imported",
        },
        {
            case: "a text of any length",
            before: [sync(1, LARGE, "imported")],
            edit: at(1, "e"),
            base: LARGE,
        },
        {
            case: "the content of the sync before a sync the host refused",
            before: [sync(1, "first", "imported"), refused(1, "refused")],
            edit: at(1, "e"),
            base: "first",
        },
        {
            case: "the content of the sync before a sync whose write failed",
            before: [sync(1, "first", "imported"), sync(1, "failed", undefined, "failed")],
            edit: at(1, "e"),
            base: "first",
        },
        {
            case: "the import a refused sync carried, for a sync that carries none",
            before: [refused(1, "refused", "imported")],
            edit: at(1, "e"),
            base: "imported",
        },
        {
            case: "the import a refused sync carried over the sync before, after the page imported again",
            before: [sync(1, "first", "imported"), refused(1, "refused", "imported again")],
            edit: at(1, "e"),
            base: "imported again",
        },
        {
            case: "the content of a save's flush before a refused sync that carried its import again",
            before: [save(1, "flushed", "imported"), refused(1, "refused", "imported")],
            edit: at(1, "e", "imported"),
            base: "flushed",
        },
        {
            case: "nothing after a refused sync made on nothing known",
            before: [refused(1, "refused")],
            edit: at(1, "e"),
            base: undefined,
        },
        {
            case: "the content of the sync before a refused sync at a revision nothing is known at",
            before: [sync(1, "first", "imported"), refused(2, "refused")],
            edit: at(1, "e"),
            base: "first",
        },
    ])("answers $case", ({ before, edit, base }) => {
        const bases = new PageSyncBase();
        before.forEach(({ edit: processed, outcome }) => bases.processed(processed, outcome));

        expect(bases.baseOf(edit)).toBe(base);
    });

    it.each<{ fate: string; outcome: DocumentSyncOutcome; base: string }>([
        { fate: "written", outcome: "applied", base: "last" },
        { fate: "already in the document", outcome: "unchanged", base: "last" },
        { fate: "merged", outcome: "merged", base: "last" },
        { fate: "already merged", outcome: "alreadyMerged", base: "last" },
        {
            fate: "not merged for a clash",
            outcome: { refusedMerge: "sameLines", editedElements: [] },
            base: "last",
        },
        {
            fate: "dropped without a base",
            outcome: { refusedMerge: "noBase", editedElements: [] },
            base: "last",
        },
        { fate: "stale", outcome: "stale", base: "last" },
        { fate: "refused by the host", outcome: "refused", base: "first" },
        { fate: "failed", outcome: "failed", base: "first" },
    ])("answers the $base edit's content after an edit $fate", ({ outcome, base }) => {
        const bases = new PageSyncBase();
        bases.processed(at(1, "first", "imported"), "applied");
        bases.processed(at(1, "last"), outcome);

        expect(bases.baseOf(at(1, "e"))).toBe(base);
    });
});
