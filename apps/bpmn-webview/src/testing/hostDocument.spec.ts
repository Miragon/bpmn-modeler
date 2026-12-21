import { describe, expect, it } from "vitest";

import { BEND_X_MOVE, BEND_X_MOVE_PLAYED, BENT_FLOW_ID } from "../__fixtures__/bendCrossingMove";
import { routesOf } from "./flowRoutes";
import { HostDocument, type HostDocumentOptions, type PageWrite } from "./hostDocument";

const LINES = "<a>\n  <b/>\n  <c/>\n  <d/>\n</a>\n";
const PEER = LINES.replace("<b/>", '<b name="peer"/>');
const OURS = LINES.replace("<d/>", '<d name="ours"/>');
const BOTH = PEER.replace("<d/>", '<d name="ours"/>');
const admitsAll: HostDocumentOptions = { admitMerged: () => "admitted" };
/** The page's first sync after it imported the opened text. */
const FIRST: PageWrite = { via: "sync", baseContent: LINES };

describe("the emulated host document", () => {
    it("accepts a webview sync made against the current revision without advancing it", () => {
        const document = new HostDocument("opened");

        expect(document.applyWebviewSync("edited", 0)).toBe("accepted");

        expect(document.text).toBe("edited");
        expect(document.revision).toBe(0);
    });

    it("advances the revision on an outside change and drops a sync made before it where it cannot merge", () => {
        const document = new HostDocument("opened");

        expect(document.applyOutsideChange("peer")).toBe(true);

        expect(document.revision).toBe(1);
        expect(document.applyWebviewSync("edited", 0)).toBe("dropped");
        expect(document.text).toBe("peer");
        expect(document.applyWebviewSync("edited", 1)).toBe("accepted");
    });

    it("takes a sync without a revision only before the first outside change", () => {
        const document = new HostDocument("opened");

        expect(document.isRevisionCurrent(undefined)).toBe(true);
        document.applyOutsideChange("peer");

        expect(document.isRevisionCurrent(undefined)).toBe(false);
    });

    it("counts an outside write of the same text as no change", () => {
        const document = new HostDocument("opened");

        expect(document.applyOutsideChange("opened")).toBe(false);

        expect(document.revision).toBe(0);
    });

    it("turns dirty on a change of its text and clean once saved", () => {
        const document = new HostDocument("opened");

        expect(document.applyWebviewSync("opened", 0)).toBe("accepted");
        expect(document.isDirty).toBe(false);
        document.applyWebviewSync("edited", 0);
        expect(document.isDirty).toBe(true);
        document.markSaved();
        expect(document.isDirty).toBe(false);
        document.applyOutsideChange("peer");
        expect(document.isDirty).toBe(true);
    });

    it("keeps every text it held and, as the base of the page's next sync, the last one written or tried, merged or not", () => {
        const document = new HostDocument("opened");

        document.applyWebviewSync("edited", 0);
        document.applyWebviewSync("edited", 0);
        document.applyOutsideChange("peer");
        document.applyWebviewSync("stale", 0);
        document.applyWebviewSync("edited after peer", 1);

        expect(document.history).toEqual([
            { revision: 0, text: "opened", cause: "opened" },
            { revision: 0, text: "edited", cause: "webviewWrite" },
            { revision: 1, text: "peer", cause: "outsideChange" },
            { revision: 1, text: "edited after peer", cause: "webviewWrite" },
        ]);
        expect([0, 1, 2].map((revision) => document.baseOf(revision))).toEqual([
            undefined,
            "edited after peer",
            undefined,
        ]);
    });

    it("merges a sync made before an outside change of other lines and advances the revision", () => {
        const document = new HostDocument(LINES, admitsAll);
        document.applyOutsideChange(PEER);

        expect(document.receiveWebviewWrite(OURS, 0, FIRST)).toEqual({ outcome: "merged" });

        expect(document.text).toBe(BOTH);
        expect(document.revision).toBe(2);
        expect(document.history.at(-1)).toEqual({
            revision: 2,
            text: BOTH,
            cause: "mergedWrite",
            sides: { base: LINES, ours: OURS, theirs: PEER },
            routesDerived: [],
        });
    });

    it("names the flow whose route a merged write derived", () => {
        const { base, ours, theirs } = BEND_X_MOVE;
        const document = new HostDocument(base);
        document.applyOutsideChange(theirs);

        expect(document.receiveWebviewWrite(ours, 0, { via: "sync", baseContent: base })).toEqual({
            outcome: "merged",
        });

        expect(document.text).toBe(BEND_X_MOVE_PLAYED);
        expect(document.history.at(-1)).toMatchObject({
            sides: BEND_X_MOVE,
            routesDerived: [BENT_FLOW_ID],
        });
    });

    it("names the derived flow of a write merged over the page's own earlier one", () => {
        const { base, theirs } = BEND_X_MOVE;
        const renamed = base.replace('name="Check order"', 'name="peer"');
        const bent = (text: string, y: number) =>
            text.replace('x="531" y="240"', `x="531" y="${y}"`);
        const document = new HostDocument(base);
        document.applyOutsideChange(renamed);
        document.receiveWebviewWrite(bent(base, 260), 0, { via: "sync", baseContent: base });
        document.applyOutsideChange(bent(theirs, 260).replace('name="Check order"', 'name="peer"'));

        expect(
            document.receiveWebviewWrite(bent(renamed, 270), 1, {
                via: "sync",
                baseContent: renamed,
            }),
        ).toEqual({ outcome: "merged" });

        expect(document.history.at(-1)?.routesDerived).toEqual([BENT_FLOW_ID]);
        expect(routesOf(document.text).get(BENT_FLOW_ID)).toContainEqual({ x: 531, y: 270 });
    });

    it("takes the merged sync as the base of its revision, so the next one there adds only itself", () => {
        const document = new HostDocument(LINES, admitsAll);
        document.applyOutsideChange(PEER);
        document.receiveWebviewWrite(OURS, 0, FIRST);

        expect(document.baseOf(0)).toBe(OURS);
        expect(document.receiveWebviewWrite(OURS.replace("<c/>", '<c name="next"/>'), 0)).toEqual({
            outcome: "merged",
        });
        expect(document.text).toBe(BOTH.replace("<c/>", '<c name="next"/>'));
    });

    it("drops a sync of the lines the outside change took, with the base it was merged against", () => {
        const document = new HostDocument(LINES, admitsAll);
        document.applyOutsideChange(PEER);

        expect(
            document.receiveWebviewWrite(LINES.replace("<b/>", '<b name="ours"/>'), 0, FIRST),
        ).toEqual({
            outcome: "dropped",
            reason: "sameLines",
            base: LINES,
        });
        expect(document.text).toBe(PEER);
    });

    it("drops a merge its gate refuses", () => {
        const document = new HostDocument(LINES, { admitMerged: () => "invalidMerge" });
        document.applyOutsideChange(PEER);

        expect(document.receiveWebviewWrite(OURS, 0, FIRST)).toMatchObject({
            outcome: "dropped",
            reason: "invalidMerge",
        });
        expect(document.revision).toBe(1);
    });

    it("merges a sync without a revision as one made at the opened revision", () => {
        const document = new HostDocument(LINES, admitsAll);
        document.applyOutsideChange(PEER);
        document.receiveWebviewWrite(OURS, 0, FIRST);

        expect(
            document.receiveWebviewWrite(OURS.replace("<c/>", '<c name="next"/>'), undefined),
        ).toEqual({ outcome: "merged" });
    });

    it("merges a sync that carries its base however many outside changes followed, as the core does", () => {
        const document = new HostDocument(LINES, admitsAll);
        for (let change = 1; change <= 20; change++) {
            document.applyOutsideChange(PEER.replace("peer", `peer ${change}`));
        }

        expect(document.receiveWebviewWrite(OURS, 0, FIRST)).toEqual({ outcome: "merged" });
        expect(document.text).toBe(BOTH.replace("peer", "peer 20"));
    });

    it("drops a sync whose base it does not know", () => {
        const document = new HostDocument(LINES, admitsAll);
        document.applyOutsideChange(PEER);

        expect(document.receiveWebviewWrite(OURS, 0)).toEqual({
            outcome: "dropped",
            reason: "noBase",
            base: undefined,
        });
    });

    it.each([
        { case: "carries none", baseContent: undefined },
        { case: "carries the import the flush carried", baseContent: LINES },
    ])(
        "merges the page's next sync on a save's write at its revision, when that sync $case",
        ({ baseContent }) => {
            const document = new HostDocument(LINES, admitsAll);
            document.receiveWebviewWrite(OURS, 0, { via: "flush", baseContent: LINES });
            document.applyOutsideChange(OURS.replace("<b/>", '<b name="peer"/>'));

            expect(
                document.receiveWebviewWrite(OURS.replace("<c/>", '<c name="next"/>'), 0, {
                    via: "sync",
                    baseContent,
                }),
            ).toEqual({ outcome: "merged" });
            expect(document.text).toBe(BOTH.replace("<c/>", '<c name="next"/>'));
        },
    );

    it("drops every sync made before an outside change where it is told not to merge", () => {
        const document = new HostDocument(LINES, { ...admitsAll, crossingEdits: "drop" });
        document.applyOutsideChange(PEER);

        expect(document.receiveWebviewWrite(OURS, 0, FIRST)).toEqual({
            outcome: "dropped",
            reason: "stale",
            base: undefined,
        });
        expect(document.text).toBe(PEER);
    });
});
