import { describe, expect, it } from "vitest";

import {
    type DiffPaneImport,
    documentChanged,
    fileOwed,
    fileRequested,
    owedFileShown,
    readyReported,
} from "./diffPaneImport";

const firstImportOf = (sentText: string): DiffPaneImport => ({ sentText, takesFiles: false });
const takingFilesOn = (sentText: string): DiffPaneImport => ({ sentText, takesFiles: true });

describe("diffPaneImport", () => {
    it("starts a first import that takes no other file whenever the page asks for its file", () => {
        expect(fileRequested("A")).toStrictEqual(firstImportOf("A"));
    });

    it.each([
        {
            case: "a pane that was sent no file",
            current: undefined,
            follows: true,
            step: { kind: "markReady", next: undefined },
        },
        {
            case: "a first import of the document's text",
            current: firstImportOf("B"),
            follows: true,
            step: { kind: "markReady", next: takingFilesOn("B") },
        },
        {
            case: "a first import of a text the document no longer holds",
            current: firstImportOf("A"),
            follows: true,
            step: { kind: "sendFile", next: takingFilesOn("B") },
        },
        {
            case: "a resent text the document no longer holds",
            current: takingFilesOn("A"),
            follows: true,
            step: { kind: "sendFile", next: takingFilesOn("B") },
        },
        {
            case: "an outdated text in a diff that keeps its versions",
            current: firstImportOf("A"),
            follows: false,
            step: { kind: "markReady", next: takingFilesOn("A") },
        },
    ])("at the ready of $case", ({ current, follows, step }) => {
        expect(readyReported(current, "B", follows)).toStrictEqual(step);
    });

    it.each([
        {
            case: "a pane that was sent no file",
            current: undefined,
            follows: true,
            step: { kind: "wait" },
        },
        {
            case: "a pane on a first import, which cannot take the file yet",
            current: firstImportOf("A"),
            follows: true,
            step: { kind: "wait" },
        },
        {
            case: "a pane that takes files and shows an older text",
            current: takingFilesOn("A"),
            follows: true,
            step: { kind: "sendFile", next: takingFilesOn("B") },
        },
        {
            case: "a pane that was sent the document's text already",
            current: takingFilesOn("B"),
            follows: true,
            step: { kind: "wait" },
        },
        {
            case: "a pane of a diff that keeps its versions",
            current: takingFilesOn("A"),
            follows: false,
            step: { kind: "wait" },
        },
    ])("after a document change to $case", ({ current, follows, step }) => {
        expect(documentChanged(current, "B", follows)).toStrictEqual(step);
    });

    it.each([
        {
            case: "nothing owed yet",
            owed: undefined,
            next: takingFilesOn("B"),
            now: takingFilesOn("B"),
        },
        // The page asked for its file and takes no other until it reports ready.
        {
            case: "a first import owed",
            owed: firstImportOf("A"),
            next: takingFilesOn("B"),
            now: firstImportOf("B"),
        },
        {
            case: "a change owed",
            owed: takingFilesOn("A"),
            next: takingFilesOn("B"),
            now: takingFilesOn("B"),
        },
    ])("owes a pane kept hidden its file on top of $case", ({ owed, next, now }) => {
        expect(fileOwed(owed, next)).toStrictEqual(now);
    });

    it.each([
        {
            case: "a pane owed its first import",
            current: undefined,
            owed: firstImportOf("A"),
            step: { kind: "sendFile", next: firstImportOf("B") },
        },
        {
            case: "a pane owed a change that shows an older text",
            current: takingFilesOn("A"),
            owed: takingFilesOn("A2"),
            step: { kind: "sendFile", next: takingFilesOn("B") },
        },
        {
            case: "a pane owed a change whose document went back to the text it shows",
            current: takingFilesOn("B"),
            owed: takingFilesOn("A"),
            step: { kind: "wait" },
        },
        // A kept-hidden pane that reloaded asks for its file again before it takes any other.
        {
            case: "a pane owed its first import again that shows the document's text",
            current: takingFilesOn("B"),
            owed: firstImportOf("A"),
            step: { kind: "sendFile", next: firstImportOf("B") },
        },
        {
            case: "a pane owed a resend at its ready, still on its first import",
            current: firstImportOf("B"),
            owed: takingFilesOn("A"),
            step: { kind: "sendFile", next: takingFilesOn("B") },
        },
    ])("once shown, sends the newest text to $case", ({ current, owed, step }) => {
        expect(owedFileShown(current, owed, "B")).toStrictEqual(step);
    });
});
