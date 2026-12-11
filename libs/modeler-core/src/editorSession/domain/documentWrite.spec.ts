import { describe, expect, it } from "vitest";

import {
    DocumentWriteOutcome,
    hostWriteOutcome,
    refusedForOutsideChangeLogLine,
} from "./documentWrite";

describe("hostWriteOutcome", () => {
    it.each<[DocumentWriteOutcome, boolean, DocumentWriteOutcome]>([
        ["applied", false, "applied"],
        ["applied", true, "applied"],
        ["unchanged", false, "unchanged"],
        ["unchanged", true, "unchanged"],
        ["refused", false, "refused"],
        ["refused", true, "stale"],
        ["stale", false, "stale"],
        ["stale", true, "stale"],
    ])(
        "reads the host's %s, revision moved during the write: %s, as %s",
        (answer, moved, expected) => {
            expect(hostWriteOutcome(answer, moved)).toBe(expected);
        },
    );
});

describe("refusedForOutsideChangeLogLine", () => {
    it("names the file, the write's revision and the one the file changed to", () => {
        expect(refusedForOutsideChangeLogLine("order.bpmn", 3, 4)).toBe(
            "order.bpmn: the editor refused a write made against revision 3: the file changed to revision 4 while it was written.",
        );
    });
});
