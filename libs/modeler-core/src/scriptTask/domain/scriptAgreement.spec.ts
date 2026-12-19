import { describe, expect, it } from "vitest";

import {
    MAX_POSTED_SCRIPTS,
    ScriptAgreement,
    ScriptReport,
    ScriptReportVerdict,
    ScriptWriteDecision,
} from "./scriptAgreement";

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
            "refuses an edit over a script it agreed on before the last",
            () => openedOnA().agreedOn("c"),
            "a",
            "b",
            { kind: "refused", documentScript: "a" },
        ],
        [
            "writes over an edit a page took where nothing was agreed",
            () => ScriptAgreement.unknown().posted("p"),
            "p",
            "b",
            { kind: "write" },
        ],
        [
            "writes over an empty script it agreed on",
            () => ScriptAgreement.on(""),
            "",
            "",
            { kind: "held" },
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

    it("keeps the newest edits a page took, up to its bound", () => {
        let agreement = openedOnA();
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

    const at = (revision: number | undefined, content: string | undefined): ScriptReport => ({
        revision,
        content,
    });

    // The tab opened on "a"; the core wrote "c", leaving the document at revision 5.
    const writtenAt5 = () => openedOnA().agreedOn("c", 5);

    it.each<[string, () => ScriptAgreement, ScriptReport, number | undefined, ScriptReportVerdict]>(
        [
            [
                "takes a change of the script the tab opened on",
                openedOnA,
                at(0, "x"),
                undefined,
                "change",
            ],
            ["echoes the script the tab opened on", openedOnA, at(0, "a"), undefined, "echo"],
            ["takes a removed script", openedOnA, at(0, undefined), undefined, "change"],
            [
                "echoes an edit a page took",
                () => openedOnA().posted("p"),
                at(0, "p"),
                undefined,
                "echo",
            ],
            [
                "takes the script agreed on before an edit a page took as a change",
                () => openedOnA().posted("p"),
                at(0, "a"),
                undefined,
                "change",
            ],
            [
                "ignores a report made on a text older than the core's write",
                writtenAt5,
                at(4, "a"),
                undefined,
                "stale",
            ],
            [
                "ignores a removal reported on a text older than the core's write",
                writtenAt5,
                at(4, undefined),
                undefined,
                "stale",
            ],
            ["echoes the core's write at its revision", writtenAt5, at(5, "c"), undefined, "echo"],
            [
                "echoes the core's write past its revision",
                writtenAt5,
                at(9, "c"),
                undefined,
                "echo",
            ],
            [
                "takes an outside change back to the script the tab opened on, past the core's write",
                writtenAt5,
                at(6, "a"),
                undefined,
                "change",
            ],
            [
                "takes a change at the revision of the core's write",
                writtenAt5,
                at(5, "x"),
                undefined,
                "change",
            ],
            [
                "ignores a report older than the core's write while a page takes the next edit",
                () => writtenAt5().posted("p"),
                at(4, "x"),
                undefined,
                "stale",
            ],
            [
                "ignores a report made on a text older than the page's own edit the document holds",
                () => openedOnA().posted("p"),
                at(3, "a"),
                4,
                "stale",
            ],
            [
                "echoes an edit a page took at the revision its edit left",
                () => openedOnA().posted("p"),
                at(4, "p"),
                4,
                "echo",
            ],
            [
                "takes the newer of the core's write and the page's edit",
                writtenAt5,
                at(5, "c"),
                7,
                "stale",
            ],
            [
                "takes a change of a page that says no revision, whatever the core wrote",
                writtenAt5,
                at(undefined, "a"),
                7,
                "change",
            ],
            [
                "takes the same script from a page that says no revision as a change",
                openedOnA,
                at(undefined, "a"),
                undefined,
                "change",
            ],
            [
                "takes any script where nothing is agreed as a change",
                () => ScriptAgreement.unknown(),
                at(0, "x"),
                undefined,
                "change",
            ],
            [
                "ignores a report older than a page's edit where nothing is agreed",
                () => ScriptAgreement.unknown(),
                at(0, "x"),
                1,
                "stale",
            ],
            [
                "echoes the script in other line endings",
                () => ScriptAgreement.on("a\r\nb"),
                at(0, "a\nb"),
                undefined,
                "echo",
            ],
            [
                "echoes an empty script agreed on",
                () => ScriptAgreement.on(""),
                at(0, ""),
                undefined,
                "echo",
            ],
            [
                "takes the script the core refused over as the newest it agreed on",
                () => writtenAt5().agreedOn("theirs", 6),
                at(6, "theirs"),
                undefined,
                "echo",
            ],
            [
                "keeps the newest revision an agreement held",
                () => writtenAt5().agreedOn("d", 3),
                at(4, "x"),
                undefined,
                "stale",
            ],
        ],
    )("%s", (_case, agreement, report, pageEditsFrom, verdict) => {
        expect(agreement().report(report, { pageEditsFrom }).verdict).toBe(verdict);
    });

    it.each<[string, () => ScriptAgreement, ScriptReport | undefined]>([
        ["the script the tab opened on", openedOnA, at(7, "a")],
        ["the edit a page took last", () => openedOnA().posted("p").posted("q"), at(7, "q")],
        ["what the page reported last", () => openedOnA().report(at(2, "x")).next, at(7, "x")],
        [
            "what the page reported last, though stale",
            () => writtenAt5().report(at(4, "x")).next,
            at(7, "x"),
        ],
        [
            "a removal the page reported",
            () => writtenAt5().report(at(4, undefined)).next,
            at(7, undefined),
        ],
        ["what the page held before the core's write", writtenAt5, at(7, "a")],
        ["nothing once the page reloaded", () => openedOnA().pageReloaded(), undefined],
        [
            "what a reloaded page reported since",
            () => openedOnA().pageReloaded().report(at(3, "x")).next,
            at(7, "x"),
        ],
        [
            "nothing where the core never heard of the page's script",
            () => ScriptAgreement.unknown(),
            undefined,
        ],
    ])(
        "has an import that reported no change of the script stand for %s",
        (_case, agreement, report) => {
            expect(agreement().importedAt(7)).toEqual(report);
        },
    );

    it.each<[string, () => ScriptAgreement, ScriptReport, ScriptReportVerdict]>([
        [
            "agrees on a change it took, from its revision on",
            () => writtenAt5().report(at(6, "x")).next,
            at(5, "y"),
            "stale",
        ],
        ["echoes a change it took", () => writtenAt5().report(at(6, "x")).next, at(6, "x"), "echo"],
        [
            "keeps the core's write after a stale report",
            () => writtenAt5().report(at(4, "x")).next,
            at(5, "c"),
            "echo",
        ],
        [
            "keeps the core's write after an echo",
            () => writtenAt5().report(at(5, "c")).next,
            at(4, "x"),
            "stale",
        ],
        [
            "keeps its revision for a change from a page that says none",
            () => writtenAt5().report(at(undefined, "x")).next,
            at(4, "y"),
            "stale",
        ],
        [
            "echoes an edit a page took after a change it took",
            () => writtenAt5().report(at(6, "x")).next.posted("p"),
            at(7, "p"),
            "echo",
        ],
    ])("%s", (_case, agreement, report, verdict) => {
        expect(agreement().report(report).verdict).toBe(verdict);
    });

    describe("with a report judged after what reached the core before it", () => {
        const took = (agreement: ScriptAgreement) => agreement.posted("p");

        it.each<
            [
                string,
                () => ScriptAgreement,
                (onArrival: ScriptAgreement) => ScriptAgreement,
                ScriptReport,
                ScriptReportVerdict,
            ]
        >([
            [
                "ignores a change the page reported before it took the tab's edit",
                openedOnA,
                took,
                at(1, "x"),
                "stale",
            ],
            [
                "ignores a change from a page that says no revision before it took the tab's edit",
                openedOnA,
                took,
                at(undefined, "x"),
                "stale",
            ],
            [
                "takes a removal the page reported before it took the tab's edit, which it drops",
                openedOnA,
                took,
                at(1, undefined),
                "change",
            ],
            [
                "takes a change the page reported after it took the tab's edit",
                () => openedOnA().posted("p"),
                (agreement) => agreement,
                at(1, "x"),
                "change",
            ],
            [
                "takes a change reported while the core wrote the tab's edit",
                openedOnA,
                (agreement) => agreement.agreedOn("c", 5),
                at(6, "x"),
                "change",
            ],
            [
                "counts the edits a page took past the core's write",
                () => openedOnA().posted("p").agreedOn("p", 3),
                (agreement) => agreement.posted("q"),
                at(4, "x"),
                "stale",
            ],
            [
                "counts the edits a page took past a change it reported",
                () => openedOnA().posted("p").report(at(1, "y")).next,
                (agreement) => agreement.posted("q"),
                at(2, "x"),
                "stale",
            ],
            [
                "counts the edits a page took past its reload",
                () => openedOnA().posted("p").pageReloaded(),
                (agreement) => agreement.posted("q"),
                at(2, "x"),
                "stale",
            ],
        ])("%s", (_case, arrived, meanwhile, report, verdict) => {
            const onArrival = arrived();

            const judged = meanwhile(onArrival).report(report, {
                editsTakenOnArrival: onArrival.editsTaken,
            });

            expect(judged.verdict).toBe(verdict);
        });

        it("keeps the edit the page took over the report it outdated", () => {
            const onArrival = openedOnA();

            const { next } = took(onArrival).report(at(1, "x"), {
                editsTakenOnArrival: onArrival.editsTaken,
            });

            expect([next.importedAt(7), next.decide("p", "b")]).toEqual([
                at(7, "p"),
                { kind: "write" },
            ]);
        });
    });

    it.each<[string, () => ScriptAgreement, string, ScriptWriteDecision]>([
        [
            "writes over the script of a change the page reported",
            () => openedOnA().report(at(1, "x")).next,
            "x",
            { kind: "write" },
        ],
        [
            "keeps what it agreed on over a stale report",
            () => writtenAt5().report(at(4, "x")).next,
            "c",
            { kind: "write" },
        ],
        [
            "refuses an edit over a script only a stale report held",
            () => writtenAt5().report(at(4, "x")).next,
            "x",
            { kind: "refused", documentScript: "x" },
        ],
        [
            "keeps the edits a page took over an echo",
            () => openedOnA().posted("p").report(at(1, "p")).next,
            "a",
            { kind: "write" },
        ],
        [
            "keeps what it agreed on over a removal the page reported",
            () => openedOnA().report(at(1, undefined)).next,
            "x",
            { kind: "refused", documentScript: "x" },
        ],
    ])("%s", (_case, agreement, inDocument, decision) => {
        expect(agreement().decide(inDocument, "b")).toEqual(decision);
    });
});
