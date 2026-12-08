import { describe, expect, it } from "vitest";

import { DocumentReadHistory } from "./documentReadHistory";

const INITIALIZED = "<definitions id='new'>\n  <process/>\n</definitions>";
const INITIALIZED_CRLF = INITIALIZED.replace(/\n/g, "\r\n");
const EDITED = "<definitions id='edited'>\n  <process/>\n</definitions>";
const PEER = "<definitions id='peer'/>";

type Step = { held: string } | { initialized: string };

describe("DocumentReadHistory", () => {
    it.each<{ case: string; steps: Step[]; blankIsNewFile: boolean }>([
        { case: "nothing seen", steps: [], blankIsNewFile: true },
        { case: "a blank document", steps: [{ held: "" }], blankIsNewFile: true },
        {
            case: "only blank documents",
            steps: [{ held: "" }, { held: " \n\t" }],
            blankIsNewFile: true,
        },
        { case: "a model at open", steps: [{ held: PEER }], blankIsNewFile: false },
        {
            case: "a model after a blank document",
            steps: [{ held: "" }, { held: PEER }],
            blankIsNewFile: false,
        },
        {
            case: "a model, then a blank document",
            steps: [{ held: PEER }, { held: "" }],
            blankIsNewFile: false,
        },
        { case: "a form model", steps: [{ held: "{}" }, { held: "\n" }], blankIsNewFile: false },
        {
            case: "its own initialisation, not read back",
            steps: [{ held: "" }, { initialized: INITIALIZED }],
            blankIsNewFile: true,
        },
        {
            case: "its own initialisation, read back before the write confirms",
            steps: [
                { held: "" },
                { held: INITIALIZED },
                { initialized: INITIALIZED },
                { held: "" },
            ],
            blankIsNewFile: true,
        },
        {
            case: "its own initialisation, read back later",
            steps: [{ held: "" }, { initialized: INITIALIZED }, { held: INITIALIZED }],
            blankIsNewFile: true,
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
            blankIsNewFile: false,
        },
        {
            case: "a peer's model before its own initialisation",
            steps: [{ held: "" }, { held: PEER }, { initialized: INITIALIZED }],
            blankIsNewFile: false,
        },
        {
            case: "a peer's model, then its own initialisation read back before the write confirms",
            steps: [{ held: PEER }, { held: INITIALIZED }, { initialized: INITIALIZED }],
            blankIsNewFile: false,
        },
        {
            case: "its own initialisation, read back with CRLF before the write confirms",
            steps: [
                { held: "" },
                { held: INITIALIZED_CRLF },
                { held: INITIALIZED },
                { initialized: INITIALIZED },
            ],
            blankIsNewFile: true,
        },
        {
            case: "its own initialisation, read back with CRLF later",
            steps: [{ held: "" }, { initialized: INITIALIZED }, { held: INITIALIZED_CRLF }],
            blankIsNewFile: true,
        },
        {
            case: "an edit after its own initialisation, read back with CRLF",
            steps: [
                { held: "" },
                { initialized: INITIALIZED },
                { held: INITIALIZED_CRLF },
                { held: EDITED.replace(/\n/g, "\r\n") },
            ],
            blankIsNewFile: false,
        },
        {
            case: "two models before any initialisation",
            steps: [{ held: INITIALIZED }, { held: PEER }, { initialized: INITIALIZED }],
            blankIsNewFile: false,
        },
    ])(
        "after $case, a blank document is a new file: $blankIsNewFile",
        ({ steps, blankIsNewFile }) => {
            const history = new DocumentReadHistory();

            steps.forEach((step) =>
                "held" in step
                    ? history.recordContent(step.held)
                    : history.recordInitialization(step.initialized),
            );

            expect(history.blankIsNewFile()).toBe(blankIsNewFile);
        },
    );
});
