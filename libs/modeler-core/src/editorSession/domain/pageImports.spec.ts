import { describe, expect, it } from "vitest";

import { IMPORT_SAMPLES, LIGHT_BELOW_MS, PageImports, PARK_ABOVE_MS } from "./pageImports";

function afterImports(...lengths: number[]): PageImports {
    return lengths.reduce(
        (imports, importMs, index) => imports.posted(index + 1).imported(index + 1, importMs),
        PageImports.none(),
    );
}

describe("PageImports", () => {
    it.each<{ case: string; lengths: number[]; heavy: boolean }>([
        { case: "a page that imported nothing yet", lengths: [], heavy: false },
        { case: "one slow import", lengths: [1200], heavy: true },
        { case: "one import at the threshold", lengths: [PARK_ABOVE_MS], heavy: false },
        { case: "one import just above the threshold", lengths: [PARK_ABOVE_MS + 1], heavy: true },
        {
            case: "two imports whose mean is above the threshold",
            lengths: [900, 1200],
            heavy: true,
        },
        { case: "two imports whose mean is the threshold", lengths: [800, 1200], heavy: false },
        { case: "one slow import among quick ones", lengths: [200, 200, 5000], heavy: false },
        {
            case: "a heavy page whose imports got a bit quicker",
            lengths: [1200, 900, 900],
            heavy: true,
        },
        {
            case: "a heavy page whose median reached the lower threshold",
            lengths: [1200, LIGHT_BELOW_MS, LIGHT_BELOW_MS],
            heavy: true,
        },
        {
            case: "a heavy page whose imports got quick",
            lengths: [1200, 900, 900, 700, 700, 700],
            heavy: false,
        },
        {
            case: "a light page whose imports got a bit slower",
            lengths: [700, 900, 900],
            heavy: false,
        },
        { case: "a slow import between quick ones", lengths: [100, 5000, 100], heavy: false },
        {
            case: "two slow imports around two quick ones",
            lengths: [5000, 100, 100, 5000],
            heavy: true,
        },
        {
            case: "a page whose slow imports fell out of the samples",
            lengths: [5000, 5000, ...Array<number>(IMPORT_SAMPLES - 1).fill(100)],
            heavy: false,
        },
        {
            case: "a page whose quick imports fell out of the samples",
            lengths: [100, 100, ...Array<number>(IMPORT_SAMPLES - 1).fill(1100)],
            heavy: true,
        },
    ])("calls $case heavy: $heavy", ({ lengths, heavy }) => {
        expect(afterImports(...lengths).heavy).toBe(heavy);
    });

    it.each<{ case: string; imports: (imports: PageImports) => PageImports; caughtUp: boolean }>([
        { case: "a page sent nothing yet", imports: (imports) => imports, caughtUp: false },
        { case: "a page sent a text", imports: (imports) => imports.posted(3), caughtUp: false },
        {
            case: "a page that reports an import it was not sent",
            imports: (imports) => imports.imported(3, 100),
            caughtUp: false,
        },
        {
            case: "a page that imported an older text than it was sent",
            imports: (imports) => imports.posted(3).imported(2, 100),
            caughtUp: false,
        },
        {
            case: "a page that imported the text it was sent",
            imports: (imports) => imports.posted(3).imported(3, 100),
            caughtUp: true,
        },
        {
            case: "a page sent a newer text after its import",
            imports: (imports) => imports.posted(3).imported(3, 100).posted(4),
            caughtUp: false,
        },
        {
            case: "a page whose import of a newer text overtook the report of an older one",
            imports: (imports) => imports.posted(4).imported(4, 100).imported(3, 100),
            caughtUp: true,
        },
        {
            case: "a page that booted after its import",
            imports: (imports) => imports.posted(3).imported(3, 100).booted(),
            caughtUp: false,
        },
        {
            case: "a booted page sent the text it imported before",
            imports: (imports) => imports.posted(3).imported(3, 100).booted().posted(3),
            caughtUp: false,
        },
    ])("calls $case caught up: $caughtUp", ({ imports, caughtUp }) => {
        expect(imports(PageImports.none()).caughtUp).toBe(caughtUp);
    });

    it.each<{ case: string; imports: (imports: PageImports) => PageImports; takesEdits: boolean }>([
        // A host whose page reports no imports, where the core handles no edit.
        {
            case: "a page the core handled no edit for",
            imports: (imports) => imports,
            takesEdits: true,
        },
        {
            case: "a page that imported texts while the core handled no edit",
            imports: (imports) => imports.posted(3).imported(2, 100),
            takesEdits: true,
        },
        {
            case: "a page the core handled an edit for",
            imports: (imports) => imports.posted(3).imported(3, 100).coreHandled(4),
            takesEdits: false,
        },
        {
            case: "a page sent the text the core left, whose import it has not reported",
            imports: (imports) => imports.coreHandled(4).posted(4),
            takesEdits: false,
        },
        {
            case: "a page that imported an older text than the core left",
            imports: (imports) => imports.coreHandled(4).posted(4).imported(3, 100),
            takesEdits: false,
        },
        {
            case: "a page that imported the text the core left",
            imports: (imports) => imports.coreHandled(4).posted(4).imported(4, 100),
            takesEdits: true,
        },
        {
            case: "a page that imported a newer text than the core left",
            imports: (imports) => imports.coreHandled(4).posted(5).imported(5, 100),
            takesEdits: true,
        },
        {
            case: "a page that imported the text the core left first but not next",
            imports: (imports) => imports.coreHandled(4).coreHandled(5).posted(4).imported(4, 100),
            takesEdits: false,
        },
        {
            case: "a page whose import report of an older text came late",
            imports: (imports) =>
                imports.coreHandled(4).posted(4).imported(4, 100).imported(3, 100),
            takesEdits: true,
        },
        {
            case: "a page the core handled an edit for after its import of a newer text",
            imports: (imports) => imports.posted(6).imported(6, 100).coreHandled(5),
            takesEdits: true,
        },
        {
            case: "a page that booted after the core handled an edit",
            imports: (imports) => imports.coreHandled(4).booted(),
            takesEdits: true,
        },
        {
            case: "a booted page the core handled an edit for",
            imports: (imports) => imports.coreHandled(4).booted().coreHandled(5),
            takesEdits: false,
        },
        {
            case: "a page whose sync the core merged into a change that crossed it",
            imports: (imports) => imports.posted(3).imported(3, 100).synced("merged", 4),
            takesEdits: false,
        },
        {
            case: "a page that imported the merge of its sync",
            imports: (imports) => imports.synced("merged", 4).posted(4).imported(4, 100),
            takesEdits: true,
        },
        {
            case: "a page that imported the text before the merge of its sync",
            imports: (imports) => imports.posted(3).synced("merged", 4).imported(3, 100),
            takesEdits: false,
        },
        {
            case: "a page whose merged sync came after the core handled an edit",
            imports: (imports) =>
                imports.coreHandled(4).synced("merged", 5).posted(4).imported(4, 100),
            takesEdits: false,
        },
        {
            case: "a page whose sync the core wrote",
            imports: (imports) => imports.posted(3).imported(3, 100).synced("applied", 4),
            takesEdits: true,
        },
        {
            case: "a page whose sync the document already held merged",
            imports: (imports) => imports.posted(3).imported(3, 100).synced("alreadyMerged", 4),
            takesEdits: true,
        },
        {
            case: "a page whose sync the core refused to merge",
            imports: (imports) =>
                imports
                    .posted(3)
                    .imported(3, 100)
                    .synced({ refusedMerge: "sameLines", editedElements: [] }, 4),
            takesEdits: true,
        },
        {
            case: "a page whose sync the core merged a part of",
            imports: (imports) =>
                imports
                    .posted(3)
                    .imported(3, 100)
                    .synced({ partRefused: "sameLines", editedElements: [] }, 4),
            takesEdits: false,
        },
        {
            case: "a page that booted after the core merged its sync",
            imports: (imports) => imports.synced("merged", 4).booted(),
            takesEdits: true,
        },
    ])("lets $case take edits: $takesEdits", ({ imports, takesEdits }) => {
        expect(imports(PageImports.none()).takesEdits).toBe(takesEdits);
    });

    // A patch costs a fraction of the import that the next change may need again.
    it.each<{ case: string; imports: (imports: PageImports) => PageImports; heavy: boolean }>([
        {
            case: "a heavy page whose changes since all patched quickly",
            imports: (imports) =>
                [2, 3, 4, 5, 6, 7].reduce(
                    (page, revision) => page.posted(revision).imported(revision, 50, true),
                    imports.posted(1).imported(1, 5000),
                ),
            heavy: true,
        },
        {
            case: "a light page whose change patched slowly",
            imports: (imports) =>
                imports.posted(1).imported(1, 100).posted(2).imported(2, 5000, true),
            heavy: false,
        },
        {
            case: "a page that only patched",
            imports: (imports) => imports.posted(1).imported(1, 5000, true),
            heavy: false,
        },
    ])("leaves a patch out of the median: calls $case heavy: $heavy", ({ imports, heavy }) => {
        expect(imports(PageImports.none()).heavy).toBe(heavy);
    });

    it("counts a patched text as imported", () => {
        expect(PageImports.none().posted(3).imported(3, 20, true).caughtUp).toBe(true);
    });

    // A booted page imports as slowly as the page before it.
    it("keeps a page heavy when it boots", () => {
        expect(afterImports(1200).booted().heavy).toBe(true);
    });

    it("leaves the value it was made from as it was", () => {
        const before = afterImports(1200);
        before.posted(9).imported(9, 100).booted();
        before.coreHandled(10);
        before.synced("merged", 11);

        expect([before.heavy, before.caughtUp, before.takesEdits]).toEqual([true, true, true]);
    });
});
