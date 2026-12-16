import { describe, expect, it } from "vitest";

import { MAX_POSTED_SCRIPTS, ScriptAgreement, ScriptWriteDecision } from "./scriptAgreement";

// Built per test, so a mutant of the agreement's own methods reaches every row.
const openedOnA = () => ScriptAgreement.on("a");

describe("ScriptAgreement", () => {
    it.each<[string, () => ScriptAgreement, string | undefined, string, ScriptWriteDecision]>([
        ["writes over the script the tab opened on", openedOnA, "a", "b", { kind: "write" }],
        ["holds an edit the document already has", openedOnA, "b", "b", { kind: "held" }],
        [
            "refuses an edit over a script that changed outside",
            openedOnA,
            "x",
            "b",
            { kind: "refused", documentScript: "x" },
        ],
        [
            "writes over an edit a page took but has not synced",
            () => openedOnA().posted("p"),
            "a",
            "b",
            { kind: "write" },
        ],
        [
            "writes over an edit a page took and synced",
            () => openedOnA().posted("p"),
            "p",
            "b",
            { kind: "write" },
        ],
        [
            "writes over any script where nothing is agreed",
            () => ScriptAgreement.unknown(),
            "x",
            "b",
            { kind: "write" },
        ],
        ["finds the script gone", openedOnA, undefined, "b", { kind: "gone" }],
        [
            "finds the script gone where nothing is agreed",
            () => ScriptAgreement.unknown(),
            undefined,
            "b",
            {
                kind: "gone",
            },
        ],
        ["writes over an empty script", () => ScriptAgreement.on(""), "", "b", { kind: "write" }],
        [
            "forgets what a page took once the tab and the document agree again",
            () => openedOnA().posted("p").agreedOn("c"),
            "p",
            "b",
            { kind: "refused", documentScript: "p" },
        ],
        [
            "takes what it agreed on last",
            () => openedOnA().agreedOn("c"),
            "c",
            "b",
            { kind: "write" },
        ],
        [
            "reads line endings as the same",
            () => ScriptAgreement.on("a\r\nb"),
            "a\nb",
            "c",
            { kind: "write" },
        ],
        [
            "holds an edit that differs from the document only in line endings",
            openedOnA,
            "b\nc",
            "b\r\nc",
            { kind: "held" },
        ],
        [
            "reads line endings of a taken edit as the same",
            () => openedOnA().posted("p\r\nq"),
            "p\nq",
            "b",
            { kind: "write" },
        ],
    ])("%s", (_case, agreement, inDocument, edit, decision) => {
        expect(agreement().decide(inDocument, edit)).toEqual(decision);
    });

    it.each<[string, () => ScriptAgreement, string, boolean]>([
        ["the script the tab opened on", openedOnA, "a", true],
        ["a script changed outside", openedOnA, "x", false],
        ["an edit a page took", () => openedOnA().posted("p"), "p", true],
        [
            "the script agreed on before an edit a page took",
            () => openedOnA().posted("p"),
            "a",
            true,
        ],
        ["the script the core wrote last", () => openedOnA().agreedOn("c"), "c", true],
        ["a script agreed on before the last", () => openedOnA().agreedOn("c"), "a", false],
        [
            "an edit a page took before the last agreement",
            () => openedOnA().posted("p").agreedOn("c"),
            "p",
            false,
        ],
        ["a script where nothing is agreed", () => ScriptAgreement.unknown(), "x", false],
        [
            "an edit a page took where nothing was agreed",
            () => ScriptAgreement.unknown().posted("p"),
            "p",
            true,
        ],
        ["the script in other line endings", () => ScriptAgreement.on("a\r\nb"), "a\nb", true],
        ["an empty script agreed on", () => ScriptAgreement.on(""), "", true],
    ])(
        "says whether the document holding %s comes from the tab",
        (_case, agreement, script, own) => {
            expect(agreement().fromTab(script)).toBe(own);
        },
    );

    it("keeps the newest edits a page took, up to its bound", () => {
        let agreement = openedOnA();
        for (let edit = 0; edit <= MAX_POSTED_SCRIPTS; edit++) {
            agreement = agreement.posted(`p${edit}`);
        }

        expect(agreement.decide("p0", "b")).toEqual({ kind: "refused", documentScript: "p0" });
        expect(agreement.decide("p1", "b")).toEqual({ kind: "write" });
        expect(agreement.decide(`p${MAX_POSTED_SCRIPTS}`, "b")).toEqual({ kind: "write" });
        expect([agreement.fromTab("p0"), agreement.fromTab("p1")]).toEqual([false, true]);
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
