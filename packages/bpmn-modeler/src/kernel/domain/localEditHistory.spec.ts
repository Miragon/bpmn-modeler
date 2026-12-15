import { describe, expect, it } from "vitest";

import { LocalEditHistory, type RecordedEdit } from "./localEditHistory";
import type { LocalEditStep } from "./localEditStep";

const rename = (after: string): LocalEditStep => ({
    kind: "label",
    elementId: "Task_1",
    before: "A",
    after,
});
const RENAME_B: RecordedEdit = { kind: "steps", steps: [rename("B")] };
const RENAME_C: RecordedEdit = { kind: "steps", steps: [rename("C")] };
const ALIGN: RecordedEdit = { kind: "derived" };
const CREATE: RecordedEdit = { kind: "opaque", command: "shape.create" };

type Change = (history: LocalEditHistory) => LocalEditHistory;
const record =
    (edit: RecordedEdit): Change =>
    (history) =>
        history.recorded(edit);
const undo: Change = (history) => history.undone();
const redo: Change = (history) => history.redone();

describe("LocalEditHistory", () => {
    it.each<{
        name: string;
        changes: Change[];
        replayable: ReturnType<LocalEditHistory["replayable"]>;
    }>([
        { name: "nothing edited", changes: [], replayable: { kind: "steps", edits: [] } },
        {
            name: "two renames in their order",
            changes: [record(RENAME_B), record(RENAME_C)],
            replayable: { kind: "steps", edits: [[rename("B")], [rename("C")]] },
        },
        {
            name: "an undone rename",
            changes: [record(RENAME_B), record(RENAME_C), undo],
            replayable: { kind: "steps", edits: [[rename("B")]] },
        },
        {
            name: "an undone and redone rename",
            changes: [record(RENAME_B), undo, redo],
            replayable: { kind: "steps", edits: [[rename("B")]] },
        },
        {
            name: "an undo with nothing to undo",
            changes: [undo, record(RENAME_B)],
            replayable: { kind: "steps", edits: [[rename("B")]] },
        },
        {
            name: "a redo after a new edit",
            changes: [record(RENAME_B), undo, record(RENAME_C), redo],
            replayable: { kind: "steps", edits: [[rename("C")]] },
        },
        {
            name: "a derived command between two renames",
            changes: [record(RENAME_B), record(ALIGN), record(RENAME_C)],
            replayable: { kind: "steps", edits: [[rename("B")], [rename("C")]] },
        },
        {
            name: "an undo of a derived command",
            changes: [record(RENAME_B), record(ALIGN), undo],
            replayable: { kind: "steps", edits: [[rename("B")]] },
        },
        {
            name: "a command no step stands for",
            changes: [record(RENAME_B), record(CREATE)],
            replayable: { kind: "notReplayable", command: "shape.create" },
        },
        {
            name: "an undone command no step stands for",
            changes: [record(RENAME_B), record(CREATE), undo],
            replayable: { kind: "steps", edits: [[rename("B")]] },
        },
    ])("$name", ({ changes, replayable }) => {
        const history = changes.reduce(
            (current, change) => change(current),
            LocalEditHistory.empty(),
        );
        expect(history.replayable()).toEqual(replayable);
    });
});
