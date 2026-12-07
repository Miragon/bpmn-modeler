import { describe, expect, it } from "vitest";

import { HostDocument } from "./hostDocument";

describe("the emulated host document", () => {
    it("accepts a webview sync made against the current revision without advancing it", () => {
        const document = new HostDocument("opened");

        expect(document.applyWebviewSync("edited", 0)).toBe("accepted");

        expect(document.text).toBe("edited");
        expect(document.revision).toBe(0);
    });

    it("advances the revision on an outside change and drops a sync made before it", () => {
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

    it("keeps every text it held and the one each revision started with", () => {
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
        expect(document.textAt(0)).toBe("opened");
        expect(document.textAt(1)).toBe("peer");
        expect(() => document.textAt(2)).toThrow("never reached revision 2");
    });
});
