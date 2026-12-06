import { describe, expect, it } from "vitest";

import {
    type DiffPaneImport,
    documentChanged,
    fileRequested,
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
            step: { kind: "wait", next: undefined },
        },
        {
            case: "a pane on a first import, which cannot take the file yet",
            current: firstImportOf("A"),
            follows: true,
            step: { kind: "wait", next: firstImportOf("A") },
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
            step: { kind: "wait", next: takingFilesOn("B") },
        },
        {
            case: "a pane of a diff that keeps its versions",
            current: takingFilesOn("A"),
            follows: false,
            step: { kind: "wait", next: takingFilesOn("A") },
        },
    ])("after a document change to $case", ({ current, follows, step }) => {
        expect(documentChanged(current, "B", follows)).toStrictEqual(step);
    });
});
