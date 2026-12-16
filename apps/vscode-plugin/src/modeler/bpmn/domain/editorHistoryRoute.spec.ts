import { describe, expect, it } from "vitest";

import { editorHistoryRoute } from "./editorHistoryRoute";

const DIAGRAM = "file:///order.bpmn";
const SEARCH_INPUT = "search:/input";

describe("editorHistoryRoute", () => {
    it.each([
        ["undo", DIAGRAM, undefined, { kind: "diagram", editorId: DIAGRAM }],
        ["redo", DIAGRAM, undefined, { kind: "diagram", editorId: DIAGRAM }],
        // A code editor's context menu names its own model.
        ["undo", DIAGRAM, DIAGRAM, { kind: "diagram", editorId: DIAGRAM }],
        ["undo", DIAGRAM, SEARCH_INPUT, { kind: "document", command: "default:undo" }],
        ["redo", DIAGRAM, SEARCH_INPUT, { kind: "document", command: "default:redo" }],
        ["undo", undefined, undefined, { kind: "document", command: "default:undo" }],
        ["redo", undefined, undefined, { kind: "document", command: "default:redo" }],
        ["undo", undefined, SEARCH_INPUT, { kind: "document", command: "default:undo" }],
    ] as const)(
        "routes %s with diagram %s and named resource %s",
        (step, diagram, resource, route) => {
            expect(editorHistoryRoute(step, diagram, resource)).toEqual(route);
        },
    );
});
