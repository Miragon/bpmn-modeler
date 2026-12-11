import { describe, expect, it } from "vitest";

import { coreCountsRevisions, DocumentRendering } from "./documentRendering";

describe("coreCountsRevisions", () => {
    it.each<[DocumentRendering, boolean]>([
        ["on-host-document-change", true],
        ["host-driven", false],
    ])("%s: %s", (rendering, counts) => {
        expect(coreCountsRevisions(rendering)).toBe(counts);
    });
});
