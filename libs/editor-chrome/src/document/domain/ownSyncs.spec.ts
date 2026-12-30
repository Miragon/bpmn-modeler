import { describe, expect, it } from "vitest";

import { OwnSyncs } from "./ownSyncs";

describe("OwnSyncs", () => {
    it("names each sync after its page load, in order", () => {
        const syncs = new OwnSyncs("page");

        expect([syncs.sent(), syncs.sent()]).toEqual(["page:1", "page:2"]);
    });

    it.each([
        { settledSync: null, takesOff: true },
        { settledSync: "page:1", takesOff: true },
        { settledSync: "page:2", takesOff: false },
        { settledSync: "earlier-load:9", takesOff: true },
    ])(
        "says $takesOff that a text with $settledSync settled takes one of two sent edits off",
        ({ settledSync, takesOff }) => {
            const syncs = new OwnSyncs("page");
            syncs.sent();
            syncs.sent();

            expect(syncs.areTakenOffBy(settledSync)).toBe(takesOff);
        },
    );

    it("counts an edit an import took off as off the canvas until a text accounts for every sync", () => {
        const syncs = new OwnSyncs("page");
        syncs.sent();
        syncs.importStarted();
        syncs.imported(null);
        syncs.sent();

        expect(syncs.areBroughtBackBy("page:1")).toBe(false);
        expect(syncs.areBroughtBackBy("page:2")).toBe(true);
    });

    it("holds nothing back for an edit an import already took off", () => {
        const syncs = new OwnSyncs("page");
        syncs.sent();
        syncs.importStarted();
        syncs.imported(null);

        expect(syncs.areTakenOffBy(null)).toBe(false);
    });

    it("brings nothing back while every edit is on the canvas", () => {
        const syncs = new OwnSyncs("page");
        syncs.sent();

        expect(syncs.areBroughtBackBy("page:1")).toBe(false);
        syncs.importStarted();
        syncs.imported("page:1");
        expect(syncs.areBroughtBackBy("page:1")).toBe(false);
    });

    it("counts an edit whose export an import overtook as off the canvas", () => {
        const syncs = new OwnSyncs("page");
        syncs.importStarted();
        syncs.imported(null);
        syncs.sent({ overtaken: true });

        expect(syncs.areTakenOffBy(null)).toBe(false);
        expect(syncs.areBroughtBackBy("page:1")).toBe(true);
    });

    // A stream of texts the page cannot read would otherwise skip the window each time.
    it("brings an edit back once per loss, whether that import succeeds or not", () => {
        const syncs = new OwnSyncs("page");
        syncs.sent();
        syncs.importStarted();
        syncs.imported(null);
        syncs.importStarted();

        expect(syncs.areBroughtBackBy("page:1")).toBe(false);
    });

    it("expects nothing back once the host settled the sync without a new text", () => {
        const syncs = new OwnSyncs("page");
        syncs.sent();
        syncs.importStarted();
        syncs.imported(null);

        syncs.answered("page:1");

        expect(syncs.areBroughtBackBy("page:1")).toBe(false);
    });

    it("still expects a later edit back once an earlier sync was settled without a new text", () => {
        const syncs = new OwnSyncs("page");
        syncs.sent();
        syncs.sent();
        syncs.importStarted();
        syncs.imported(null);

        syncs.answered("page:1");

        expect(syncs.areBroughtBackBy("page:2")).toBe(true);
    });

    it("expects nothing back when the answer came while the text was imported", () => {
        const syncs = new OwnSyncs("page");
        syncs.sent();
        syncs.importStarted();
        syncs.answered("page:1");
        syncs.imported(null);

        expect(syncs.areBroughtBackBy("page:1")).toBe(false);
    });

    it("forgets every sync with an import whose host names none", () => {
        const syncs = new OwnSyncs("page");
        syncs.sent();
        syncs.importStarted();
        syncs.imported(undefined);

        expect(syncs.areTakenOffBy(null)).toBe(false);
        expect(syncs.areBroughtBackBy("page:1")).toBe(false);
    });
});
