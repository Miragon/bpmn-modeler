import { describe, expect, it } from "vitest";

import { MAX_POSTED_SCRIPTS, ScriptAgreement, ScriptWriteDecision } from "./scriptAgreement";

const OPENED_ON_A = ScriptAgreement.on("a");

describe("ScriptAgreement", () => {
    it.each<[string, ScriptAgreement, string | undefined, string, ScriptWriteDecision]>([
        ["writes over the script the tab opened on", OPENED_ON_A, "a", "b", { kind: "write" }],
        ["holds an edit the document already has", OPENED_ON_A, "b", "b", { kind: "held" }],
        [
            "refuses an edit over a script that changed outside",
            OPENED_ON_A,
            "x",
            "b",
            { kind: "refused", documentScript: "x" },
        ],
        [
            "writes over an edit a page took but has not synced",
            OPENED_ON_A.posted("p"),
            "a",
            "b",
            { kind: "write" },
        ],
        [
            "writes over an edit a page took and synced",
            OPENED_ON_A.posted("p"),
            "p",
            "b",
            { kind: "write" },
        ],
        [
            "writes over any script where nothing is agreed",
            ScriptAgreement.unknown(),
            "x",
            "b",
            { kind: "write" },
        ],
        ["finds the script gone", OPENED_ON_A, undefined, "b", { kind: "gone" }],
        [
            "finds the script gone where nothing is agreed",
            ScriptAgreement.unknown(),
            undefined,
            "b",
            {
                kind: "gone",
            },
        ],
        ["writes over an empty script", ScriptAgreement.on(""), "", "b", { kind: "write" }],
        [
            "forgets what a page took once the tab and the document agree again",
            OPENED_ON_A.posted("p").agreedOn("c"),
            "p",
            "b",
            { kind: "refused", documentScript: "p" },
        ],
        ["takes what it agreed on last", OPENED_ON_A.agreedOn("c"), "c", "b", { kind: "write" }],
        [
            "reads line endings as the same",
            ScriptAgreement.on("a\r\nb"),
            "a\nb",
            "c",
            { kind: "write" },
        ],
        [
            "holds an edit that differs from the document only in line endings",
            OPENED_ON_A,
            "b\nc",
            "b\r\nc",
            { kind: "held" },
        ],
        [
            "reads line endings of a taken edit as the same",
            OPENED_ON_A.posted("p\r\nq"),
            "p\nq",
            "b",
            { kind: "write" },
        ],
    ])("%s", (_case, agreement, inDocument, edit, decision) => {
        expect(agreement.decide(inDocument, edit)).toEqual(decision);
    });

    it("keeps the newest edits a page took, up to its bound", () => {
        let agreement = OPENED_ON_A;
        for (let edit = 0; edit <= MAX_POSTED_SCRIPTS; edit++) {
            agreement = agreement.posted(`p${edit}`);
        }

        expect(agreement.decide("p0", "b")).toEqual({ kind: "refused", documentScript: "p0" });
        expect(agreement.decide("p1", "b")).toEqual({ kind: "write" });
        expect(agreement.decide(`p${MAX_POSTED_SCRIPTS}`, "b")).toEqual({ kind: "write" });
    });

    it("keeps eight edits a page took", () => {
        expect(MAX_POSTED_SCRIPTS).toBe(8);
    });

    it("leaves the agreement it was asked of as it was", () => {
        const opened = ScriptAgreement.on("a");

        opened.posted("p");
        opened.agreedOn("c");

        expect(opened.decide("p", "b")).toEqual({ kind: "refused", documentScript: "p" });
        expect(opened.decide("a", "b")).toEqual({ kind: "write" });
    });
});
