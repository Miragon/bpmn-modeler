import { describe, expect, it } from "vitest";

import { HostDocumentRevisions } from "./hostDocumentRevisions";

describe("HostDocumentRevisions", () => {
    describe("receive", () => {
        it("classifies the first document as initial, whatever its revision", () => {
            const revisions = new HostDocumentRevisions();

            expect(revisions.receive(7)).toBe("initial");
        });

        it("classifies a later document at the same or a newer revision as an update", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(3);

            expect(revisions.receive(3)).toBe("update");
            expect(revisions.receive(4)).toBe("update");
        });

        it("classifies a document older than the latest received as stale", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(7);

            expect(revisions.receive(6)).toBe("stale");
        });

        it("keeps a stale document from lowering the bar for the next one", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(7);
            revisions.receive(2);

            expect(revisions.receive(5)).toBe("stale");
        });

        it("still treats the first document after a stale one as an update", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(7);
            revisions.receive(2);

            expect(revisions.receive(8)).toBe("update");
        });
    });

    describe("version", () => {
        it("starts at zero and counts every accepted document", () => {
            const revisions = new HostDocumentRevisions();
            expect(revisions.version).toBe(0);

            revisions.receive(1);
            revisions.receive(2);

            expect(revisions.version).toBe(2);
        });

        it("does not count a document that repeats the text the page has", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(4);

            expect(revisions.receive(4, { repeated: true })).toBe("update");

            expect(revisions.version).toBe(1);
        });

        it("does not count a stale document", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(4);

            revisions.receive(1);

            expect(revisions.version).toBe(1);
        });
    });

    describe("isCurrent", () => {
        it("holds for a snapshot while no newer document arrived", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(1);
            const snapshot = revisions.version;

            expect(revisions.isCurrent(snapshot)).toBe(true);
        });

        it("goes stale once another document is accepted", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(1);
            const snapshot = revisions.version;

            revisions.receive(2);

            expect(revisions.isCurrent(snapshot)).toBe(false);
        });

        it("survives a stale document", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(4);
            const snapshot = revisions.version;

            revisions.receive(1);

            expect(revisions.isCurrent(snapshot)).toBe(true);
        });
    });

    describe("representedRevision", () => {
        it("stays at zero until a document is imported", () => {
            const revisions = new HostDocumentRevisions();

            revisions.receive(5);

            expect(revisions.representedRevision).toBe(0);
        });

        it("follows the import of the latest document", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(5);

            revisions.markImported(5);

            expect(revisions.representedRevision).toBe(5);
        });

        it("follows the import of a document a newer push overtook while it ran, not that push", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(5);
            revisions.markImported(5);
            revisions.receive(6);

            revisions.receive(7);
            revisions.markImported(6);

            expect(revisions.representedRevision).toBe(6);
        });

        it("accepts the import once the overtaking document lands", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(6);
            revisions.receive(7);
            revisions.markImported(6);

            revisions.markImported(7);

            expect(revisions.representedRevision).toBe(7);
        });
    });
    describe("modelRevision", () => {
        type Step = { receive: number } | { start: number } | { import: number } | "fail" | "edit";

        const modelRevisionAfter = (steps: Step[]) => {
            const revisions = new HostDocumentRevisions();
            for (const step of steps) {
                if (step === "edit") revisions.markEdited();
                else if (step === "fail") revisions.importFailed();
                else if ("receive" in step) revisions.receive(step.receive);
                else if ("start" in step) revisions.startImport(step.start);
                else revisions.markImported(step.import);
            }
            return revisions.modelRevision;
        };

        it.each<[string, Step[], number]>([
            ["stands on no revision before the first import", [{ receive: 3 }], 0],
            [
                "stands on the revision an import brings while it runs",
                [{ receive: 3 }, { start: 3 }],
                3,
            ],
            [
                "stands on the imported revision once the import ended",
                [{ receive: 3 }, { start: 3 }, { import: 3 }],
                3,
            ],
            [
                "stands on the revision it imported for an edit made since",
                [{ receive: 3 }, { start: 3 }, { import: 3 }, { receive: 4 }, "edit"],
                3,
            ],
            [
                "stands on the newer revision while it imports a host push",
                [{ receive: 3 }, { start: 3 }, { import: 3 }, { receive: 4 }, { start: 4 }],
                4,
            ],
            [
                "stands on the revision it held before an import that failed",
                [{ receive: 3 }, { start: 3 }, { import: 3 }, { receive: 4 }, { start: 4 }, "fail"],
                3,
            ],
            [
                "stands on the revision an import brings after one that failed",
                [{ receive: 3 }, { start: 3 }, "fail", { receive: 4 }, { start: 4 }],
                4,
            ],
        ])("%s", (_name, steps, expected) => {
            expect(modelRevisionAfter(steps)).toBe(expected);
        });
    });

    describe("isEditedSinceImport", () => {
        type Step = { receive: number } | { import: number } | "edit";

        const editedAfter = (steps: Step[]) => {
            const revisions = new HostDocumentRevisions();
            for (const step of steps) {
                if (step === "edit") revisions.markEdited();
                else if ("receive" in step) revisions.receive(step.receive);
                else revisions.markImported(step.import);
            }
            return revisions.isEditedSinceImport;
        };

        it.each<[string, Step[], boolean]>([
            ["a freshly imported document is unedited", [{ receive: 1 }, { import: 1 }], false],
            ["an edit marks the imported document", [{ receive: 1 }, { import: 1 }, "edit"], true],
            [
                "a host push alone keeps the edit",
                [{ receive: 1 }, { import: 1 }, "edit", { receive: 2 }],
                true,
            ],
            [
                "the import of a host push replaces the edit",
                [{ receive: 1 }, { import: 1 }, "edit", { receive: 2 }, { import: 2 }],
                false,
            ],
            [
                "an import a newer push overtook still replaces the edit",
                [
                    { receive: 1 },
                    { import: 1 },
                    "edit",
                    { receive: 2 },
                    { receive: 3 },
                    { import: 2 },
                ],
                false,
            ],
            [
                "an edit after the last import marks it again",
                [{ receive: 1 }, { import: 1 }, "edit", { receive: 2 }, { import: 2 }, "edit"],
                true,
            ],
        ])("%s", (_name, steps, expected) => {
            expect(editedAfter(steps)).toBe(expected);
        });
    });

    describe("host revision sequences", () => {
        type Step = { receive: number } | { import: number } | "export";

        const play = (steps: Step[]) => {
            const revisions = new HostDocumentRevisions();
            let exportSnapshot: number | undefined;
            for (const step of steps) {
                if (step === "export") exportSnapshot = revisions.version;
                else if ("receive" in step) revisions.receive(step.receive);
                else revisions.markImported(step.import);
            }
            return {
                representedRevision: revisions.representedRevision,
                version: revisions.version,
                exportIsCurrent:
                    exportSnapshot === undefined || revisions.isCurrent(exportSnapshot),
            };
        };

        it.each<[string, Step[], ReturnType<typeof play>]>([
            [
                "out-of-order revisions keep the newest import",
                [{ receive: 1 }, { import: 1 }, { receive: 3 }, { receive: 2 }, { import: 3 }],
                { representedRevision: 3, version: 2, exportIsCurrent: true },
            ],
            [
                "a late import of an overtaken revision does not regress",
                [{ receive: 1 }, { receive: 2 }, { import: 2 }, { import: 1 }],
                { representedRevision: 2, version: 2, exportIsCurrent: true },
            ],
            [
                "an export racing a host push is dropped",
                [{ receive: 1 }, { import: 1 }, "export", { receive: 2 }],
                { representedRevision: 1, version: 2, exportIsCurrent: false },
            ],
            [
                "an export racing only a stale push survives",
                [{ receive: 5 }, { import: 5 }, "export", { receive: 4 }],
                { representedRevision: 5, version: 1, exportIsCurrent: true },
            ],
            [
                "a reseed at the same revision invalidates an in-flight export",
                [{ receive: 4 }, { import: 4 }, "export", { receive: 4 }, { import: 4 }],
                { representedRevision: 4, version: 2, exportIsCurrent: false },
            ],
            [
                "an export after the last push is current",
                [{ receive: 1 }, { receive: 2 }, { import: 2 }, "export"],
                { representedRevision: 2, version: 2, exportIsCurrent: true },
            ],
        ])("%s", (_name, steps, expected) => {
            expect(play(steps)).toEqual(expected);
        });
    });

    describe("importedSince", () => {
        it("holds once an import ended after the snapshot, even of an older revision", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(2);
            const snapshot = revisions.importCount;

            revisions.markImported(1);

            expect(revisions.importedSince(snapshot)).toBe(true);
        });

        it("does not hold for a push that was not imported yet", () => {
            const revisions = new HostDocumentRevisions();
            revisions.receive(1);
            revisions.markImported(1);
            const snapshot = revisions.importCount;

            revisions.receive(2);

            expect(revisions.importedSince(snapshot)).toBe(false);
        });
    });

    describe("attemptedRevision", () => {
        it("is the newest import's, while it runs, once it ended and once it failed", () => {
            const revisions = new HostDocumentRevisions();
            expect(revisions.attemptedRevision).toBeUndefined();

            revisions.startImport(1);
            expect(revisions.attemptedRevision).toBe(1);
            revisions.markImported(1);
            expect(revisions.attemptedRevision).toBe(1);
            revisions.startImport(2);
            revisions.importFailed();

            expect(revisions.attemptedRevision).toBe(2);
            expect(revisions.representedRevision).toBe(1);
        });
    });
});
