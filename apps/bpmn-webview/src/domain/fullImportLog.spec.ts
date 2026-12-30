import { describe, expect, it } from "vitest";

import { fullImportLogLine } from "./fullImportLog";

describe("fullImportLogLine", () => {
    it("says why a text was imported in full", () => {
        expect(fullImportLogLine("Task_1_di has no bounds")).toBe(
            "The document's text was imported in full: Task_1_di has no bounds",
        );
    });
});
