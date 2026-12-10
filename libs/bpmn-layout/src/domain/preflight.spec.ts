import { describe, expect, it } from "vitest";

import { analyzeCleanability, analyzeLayoutability } from "./preflight";
import type { PreflightModel } from "./preflight";

function model(over: Partial<PreflightModel> = {}): PreflightModel {
    return { editable: true, editingLocked: false, elementCount: 5, ...over };
}

describe("analyzeLayoutability", () => {
    it("allows a non-empty, editable surface", () => {
        expect(analyzeLayoutability(model())).toBeUndefined();
    });

    it("refuses a read-only surface", () => {
        expect(analyzeLayoutability(model({ editable: false }))).toBe("UNSUPPORTED_SURFACE");
    });

    it("refuses a surface whose document cannot be read, which is read-only for now", () => {
        expect(analyzeLayoutability(model({ editingLocked: true }))).toBe("DOCUMENT_UNREADABLE");
    });

    it("names the viewer before the lock: the viewer never formats", () => {
        expect(analyzeLayoutability(model({ editable: false, editingLocked: true }))).toBe(
            "UNSUPPORTED_SURFACE",
        );
    });

    it("refuses an empty diagram", () => {
        expect(analyzeLayoutability(model({ elementCount: 0 }))).toBe("EMPTY_DIAGRAM");
    });

    it("reports the surface before anything else — it is the reason nothing else can be checked", () => {
        expect(analyzeLayoutability(model({ editable: false, elementCount: 0 }))).toBe(
            "UNSUPPORTED_SURFACE",
        );
    });
});

describe("analyzeCleanability", () => {
    it("refuses while the document's text cannot be read", () => {
        expect(analyzeCleanability({ editingLocked: true })).toBe("DOCUMENT_UNREADABLE");
    });

    it("allows a cleanup otherwise, of an empty diagram too", () => {
        expect(analyzeCleanability({ editingLocked: false })).toBeUndefined();
    });
});
