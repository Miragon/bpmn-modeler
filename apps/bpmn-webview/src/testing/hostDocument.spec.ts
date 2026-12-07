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
});
