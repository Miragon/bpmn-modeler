import { describe, expect, it } from "vitest";

import {
    droppedEditLogLine,
    refusedForOutsideChangeLogLine,
} from "../../../../../libs/modeler-core/src/editorSession/domain/droppedEditNotice";
import type { MergeRefusal } from "../../../../../libs/modeler-core/src/editorSession/domain/documentWrite";

import {
    isEditRefusal,
    isFileModifiedSince,
    isOurRefusedWrite,
    isOurWarning,
    isSaveError,
    linesBetween,
    type LogLine,
    ourDroppedEditOf,
    parseVsCodeLog,
} from "./logLines";

const RENDERER = [
    "2026-12-11 11:10:15.421 [info] Started local extension host with pid 42.",
    "2026-12-11 11:10:16.002 [warning] IGNORING workspace edit: Error: designiq:/soak/models/processes/order.bpmn has changed in the meantime",
    "2026-12-11 11:10:17.500 [error] [text file model] handleSaveError(1) - exit - resulted in a save error: FileOperationError: File Modified Since designiq:/soak/models/processes/order.bpmn",
    "    at continuation line",
    "2026-12-11 11:10:18.000 [error] [text file model] handleSaveError(2) - exit - resulted in a save error: Error: unable to write",
].join("\n");

// Our host's own wording, so a rewording in the core fails here rather than turning our refusals into designIQ's.
const OURS = [
    `2026-12-11 11:10:16.004 [warning] ${droppedEditLogLine("order.bpmn", "writeRefused", { via: "sync" })}`,
    `2026-12-11 11:10:16.300 [warning] ${droppedEditLogLine("order.bpmn", "staleRevision", { via: "sync", documentRevision: 3 })}`,
    "2026-12-11 11:10:16.400 [info] opened order.bpmn",
    `2026-12-11 11:10:16.500 [warning] ${droppedEditLogLine("order.bpmn", "writeRefused", { via: "save" })}`,
    `2026-12-11 11:10:16.600 [info] ${refusedForOutsideChangeLogLine("order.bpmn", 4, 5)}`,
].join("\n");

describe("parseVsCodeLog", () => {
    it("reads each entry's time, level and text, with its continuation lines", () => {
        const lines = parseVsCodeLog(RENDERER, 0);
        expect(lines).toHaveLength(4);
        expect(lines[0]).toEqual({
            at: Date.UTC(2026, 11, 11, 11, 10, 15, 421),
            level: "info",
            text: "Started local extension host with pid 42.",
        });
        expect(lines[2].text).toContain("at continuation line");
    });

    it("reads local times with the zone offset of the machine that wrote them", () => {
        // getTimezoneOffset() is -60 in UTC+1: local 11:10 is 10:10 UTC.
        const [line] = parseVsCodeLog(RENDERER, -60);
        expect(line.at).toBe(Date.UTC(2026, 11, 11, 10, 10, 15, 421));
    });
});

describe("log line kinds", () => {
    const renderer = parseVsCodeLog(RENDERER, 0);
    const ours = parseVsCodeLog(OURS, 0);

    it.each([
        ["an edit refusal", isEditRefusal, renderer, [1]],
        ["a save error", isSaveError, renderer, [2, 3]],
        ["File Modified Since", isFileModifiedSince, renderer, [2]],
        ["our refused write", isOurRefusedWrite, ours, [0, 3, 4]],
        ["our warning", isOurWarning, ours, [0, 1, 3]],
    ] as const)("finds %s", (_name, predicate, lines, indexes) => {
        expect(lines.flatMap((line, index) => (predicate(line) ? [index] : []))).toEqual(indexes);
    });
});

describe("linesBetween", () => {
    it("keeps the lines of a try's window, both ends included", () => {
        const lines = parseVsCodeLog(RENDERER, 0);
        const from = Date.UTC(2026, 11, 11, 11, 10, 16, 2);
        const to = Date.UTC(2026, 11, 11, 11, 10, 17, 500);
        expect(linesBetween(lines, from, to).map((line) => line.level)).toEqual([
            "warning",
            "error",
        ]);
    });
});

describe("ourDroppedEditOf", () => {
    const warning = (text: string, level = "warning"): LogLine => ({ at: 0, level, text });
    const refusedMerge = (refusedMerge: MergeRefusal) =>
        droppedEditLogLine("order.bpmn", "staleRevision", {
            via: "sync",
            documentRevision: 3,
            refusedMerge,
            editedElements: [{ elementId: "Task_ShipOrder", elementName: "Ship order" }],
        });

    it.each([
        "noBase",
        "sameLines",
        "lineBound",
        "invalidMerge",
        "unreadableDocument",
        "keptChanging",
    ] as const)("reads the host's drop of a merge refused as %s", (reason) => {
        expect(ourDroppedEditOf(warning(refusedMerge(reason)))).toEqual({
            source: "host",
            reason,
        });
    });

    it.each([
        [
            "a stale edit with no merge",
            droppedEditLogLine("order.bpmn", "staleRevision", { via: "sync", documentRevision: 3 }),
            "staleUnmerged",
        ],
        [
            "a refused write",
            droppedEditLogLine("order.bpmn", "writeRefused", { via: "save" }),
            "writeRefused",
        ],
    ] as const)("reads the host's drop of %s", (_name, text, reason) => {
        expect(ourDroppedEditOf(warning(text))).toEqual({ source: "host", reason });
    });

    it("counts any other warning of our channel as the page's", () => {
        expect(ourDroppedEditOf(warning('Label "Ours 3" of Task_ShipOrder was discarded'))).toEqual(
            { source: "page", reason: null },
        );
    });

    it("ignores info lines, such as a refused write that was merged", () => {
        expect(
            ourDroppedEditOf(warning(refusedForOutsideChangeLogLine("order.bpmn", 4, 5), "info")),
        ).toBeNull();
    });
});
