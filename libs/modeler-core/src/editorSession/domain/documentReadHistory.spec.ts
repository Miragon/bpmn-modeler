import { describe, expect, it } from "vitest";

import { DocumentReadHistory } from "./documentReadHistory";

const INITIALIZED = "<definitions id='new'>\n  <process/>\n</definitions>";
const INITIALIZED_CRLF = INITIALIZED.replace(/\n/g, "\r\n");
const EDITED = "<definitions id='edited'>\n  <process/>\n</definitions>";
const PEER = "<definitions id='peer'/>";

type Step = { held: string } | { initialized: string };

describe("DocumentReadHistory", () => {
    it.each<{ case: string; steps: Step[]; isNewFile: boolean }>([
        { case: "nothing seen", steps: [], isNewFile: true },
        { case: "a blank document", steps: [{ held: "" }], isNewFile: true },
        {
            case: "only blank documents",
            steps: [{ held: "" }, { held: " \n\t" }],
            isNewFile: true,
        },
        { case: "a model at open", steps: [{ held: PEER }], isNewFile: false },
        {
            case: "a model after a blank document",
            steps: [{ held: "" }, { held: PEER }],
            isNewFile: false,
        },
        {
            case: "a model, then a blank document",
            steps: [{ held: PEER }, { held: "" }],
            isNewFile: false,
        },
        { case: "a form model", steps: [{ held: "{}" }, { held: "\n" }], isNewFile: false },
        {
            case: "its own initialisation, not read back",
            steps: [{ held: "" }, { initialized: INITIALIZED }],
            isNewFile: true,
        },
        {
            case: "its own initialisation, read back before the write confirms",
            steps: [
                { held: "" },
                { held: INITIALIZED },
                { initialized: INITIALIZED },
                { held: "" },
            ],
            isNewFile: true,
        },
        {
            case: "its own initialisation, read back later",
            steps: [{ held: "" }, { initialized: INITIALIZED }, { held: INITIALIZED }],
            isNewFile: true,
        },
        {
            case: "an edit after its own initialisation",
            steps: [
                { held: "" },
                { held: INITIALIZED },
                { initialized: INITIALIZED },
                { held: EDITED },
                { held: "" },
            ],
            isNewFile: false,
        },
        {
            case: "a peer's model before its own initialisation",
            steps: [{ held: "" }, { held: PEER }, { initialized: INITIALIZED }],
            isNewFile: false,
        },
        {
            case: "a peer's model, then its own initialisation read back before the write confirms",
            steps: [{ held: PEER }, { held: INITIALIZED }, { initialized: INITIALIZED }],
            isNewFile: false,
        },
        {
            case: "its own initialisation, read back with CRLF before the write confirms",
            steps: [
                { held: "" },
                { held: INITIALIZED_CRLF },
                { held: INITIALIZED },
                { initialized: INITIALIZED },
            ],
            isNewFile: true,
        },
        {
            case: "its own initialisation, read back with CRLF later",
            steps: [{ held: "" }, { initialized: INITIALIZED }, { held: INITIALIZED_CRLF }],
            isNewFile: true,
        },
        {
            case: "an edit after its own initialisation, read back with CRLF",
            steps: [
                { held: "" },
                { initialized: INITIALIZED },
                { held: INITIALIZED_CRLF },
                { held: EDITED.replace(/\n/g, "\r\n") },
            ],
            isNewFile: false,
        },
        {
            case: "two models before any initialisation",
            steps: [{ held: INITIALIZED }, { held: PEER }, { initialized: INITIALIZED }],
            isNewFile: false,
        },
    ])("after $case, a blank document is a new file: $isNewFile", ({ steps, isNewFile }) => {
        const history = new DocumentReadHistory();

        steps.forEach((step) =>
            "held" in step
                ? history.recordContent(step.held)
                : history.recordInitialization(step.initialized),
        );

        expect(history.isNewFile("\n")).toBe(isNewFile);
    });

    it("never takes a document with content for a new file", () => {
        const history = new DocumentReadHistory();

        expect(history.isNewFile("<definitions/>")).toBe(false);
    });
});
