import { describe, expect, it } from "vitest";

import { OwedOrPosted, PageVisibility } from "../../kernel/domain/pageVisibility";
import { DiffPaneImport } from "./diffPaneImport";
import { OwedPaneFile } from "./owedPaneFile";

const firstImportOf = (sentText: string): DiffPaneImport => ({ sentText, takesFiles: false });
const takingFilesOn = (sentText: string): DiffPaneImport => ({ sentText, takesFiles: true });

type Send = readonly [DiffPaneImport, PageVisibility | undefined];

function afterSends(...sends: Send[]): { outcomes: OwedOrPosted[]; owed: OwedPaneFile } {
    const owed = new OwedPaneFile();
    return { outcomes: sends.map(([next, page]) => owed.send(next, page)), owed };
}

describe("OwedPaneFile", () => {
    it.each<{ case: string; sends: Send[]; outcomes: string[]; dueOnShow: unknown }>([
        {
            case: "a shown pane",
            sends: [[takingFilesOn("A"), "shown"]],
            outcomes: ["post"],
            dueOnShow: { kind: "wait" },
        },
        {
            case: "a host that reports no visibility",
            sends: [[takingFilesOn("A"), undefined]],
            outcomes: ["post"],
            dueOnShow: { kind: "wait" },
        },
        // An unloaded pane asks for its file again itself once shown.
        {
            case: "an unloaded pane",
            sends: [[takingFilesOn("A"), "unloaded"]],
            outcomes: ["post"],
            dueOnShow: { kind: "wait" },
        },
        {
            case: "a pane kept hidden",
            sends: [[takingFilesOn("A"), "keptHidden"]],
            outcomes: ["owe"],
            dueOnShow: { kind: "sendFile", next: takingFilesOn("B") },
        },
        {
            case: "a pane kept hidden through its first import and a change",
            sends: [
                [firstImportOf("A"), "keptHidden"],
                [takingFilesOn("A2"), "keptHidden"],
            ],
            outcomes: ["owe", "owe"],
            dueOnShow: { kind: "sendFile", next: firstImportOf("B") },
        },
        {
            case: "a pane given its file after it was owed one",
            sends: [
                [takingFilesOn("A"), "keptHidden"],
                [takingFilesOn("A2"), "shown"],
            ],
            outcomes: ["owe", "post"],
            dueOnShow: { kind: "wait" },
        },
    ])("posts or owes the file to $case", ({ sends, outcomes, dueOnShow }) => {
        const result = afterSends(...sends);

        expect(result.outcomes).toEqual(outcomes);
        expect(result.owed.pageChanged("shown", takingFilesOn("A"), "B")).toStrictEqual(dueOnShow);
    });

    it("sends what it owes once, and nothing on the next show", () => {
        const { owed } = afterSends([takingFilesOn("A"), "keptHidden"]);

        expect([
            owed.pageChanged("shown", takingFilesOn("A"), "B"),
            owed.pageChanged("shown", takingFilesOn("A"), "B"),
        ]).toStrictEqual([{ kind: "sendFile", next: takingFilesOn("B") }, { kind: "wait" }]);
    });

    // A host may report a view state change that leaves the pane hidden, such as a blur.
    it.each<PageVisibility>(["keptHidden", "unloaded"])(
        "keeps what it owes while the pane changes to %s",
        (page) => {
            const { owed } = afterSends([takingFilesOn("A"), "keptHidden"]);

            expect([
                owed.pageChanged(page, takingFilesOn("A"), "B"),
                owed.pageChanged("shown", takingFilesOn("A"), "B"),
            ]).toStrictEqual([undefined, { kind: "sendFile", next: takingFilesOn("B") }]);
        },
    );
});
