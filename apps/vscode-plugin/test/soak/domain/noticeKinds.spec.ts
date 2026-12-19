import { describe, expect, it } from "vitest";

import { droppedEditNotice } from "../../../../../libs/modeler-core/src/editorSession/domain/droppedEditNotice";
import type { DroppedEdits } from "../../../../../libs/modeler-core/src/editorSession/domain/droppedEdit";
import { isOurDroppedEditNotice, kindOfNotice } from "./noticeKinds";

// Every wording the core shows for a dropped edit, so the classifier cannot drift from it.
const OUR_DROPS: readonly [string, DroppedEdits][] = [
    ["stale", [{ cause: "staleRevision" }]],
    ["refused", [{ cause: "writeRefused" }]],
    ["export", [{ cause: "exportFailed" }]],
    ["named", [{ cause: "writeRefused", elements: [{ elementId: "Task_A", elementName: "A" }] }]],
    ["several", [{ cause: "staleRevision" }, { cause: "staleRevision" }]],
    ["mixed", [{ cause: "staleRevision" }, { cause: "writeRefused" }]],
    ["command", [{ cause: "commandFailed", lost: { edit: "command", elementId: "Task_A" } }]],
    [
        "several commands",
        [
            { cause: "commandFailed", lost: { edit: "command" } },
            { cause: "commandFailed", lost: { edit: "command" } },
        ],
    ],
    ["label", [{ cause: "staleRevision", lost: { edit: "labelEdit", text: "Dispatch" } }]],
    ["panel", [{ cause: "importFailed", lost: { edit: "panelInput", text: "Ship" } }]],
    ["gesture", [{ cause: "staleRevision", lost: { edit: "gesture", elementId: "Task_A" } }]],
    [
        "refused while unreadable",
        [{ cause: "documentUnreadable", lost: { edit: "refusedEdit", elementId: "Task_A" } }],
    ],
    ["refused label", [{ cause: "documentUnreadable", lost: { edit: "refusedEdit", text: "x" } }]],
    [
        "several unreadable",
        [
            { cause: "documentUnreadable", lost: { edit: "refusedEdit" } },
            { cause: "documentUnreadable", lost: { edit: "refusedEdit" } },
        ],
    ],
];

describe("kindOfNotice", () => {
    it.each(OUR_DROPS)("recognises our notice for a %s drop", (_name, drops) => {
        expect(kindOfNotice(droppedEditNotice("order.bpmn", drops).message)).toBe("ourDroppedEdit");
    });

    it.each([
        [
            "Failed to save 'order.bpmn': The content of the file is newer. Please compare your version with the file contents or overwrite the content of the file with your changes.",
            "fileModifiedSince",
        ],
        [
            "Failed to save 'order.bpmn': The content of the file is newer. Do you want to overwrite the file with your changes?",
            "fileModifiedSince",
        ],
        ["designIQ: could not connect to the Live Host", "designIq"],
        ["real-chain soak: notice detector check", "selfCheck"],
        ["Extension host terminated unexpectedly.", "other"],
    ])("classifies %j", (text, kind) => {
        expect(kindOfNotice(text)).toBe(kind);
    });
});

describe("isOurDroppedEditNotice", () => {
    it.each([
        ['Your last edit of "A" in order.bpmn was discarded.', true],
        ["designIQ: reconnecting", false],
    ] as const)("tells %j as %s", (text, ours) => {
        expect(isOurDroppedEditNotice({ text })).toBe(ours);
    });
});
