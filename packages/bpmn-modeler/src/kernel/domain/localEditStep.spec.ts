import { describe, expect, it } from "vitest";

import {
    type LiveEditValue,
    type LocalEditAcrossImport,
    localEditAcrossImport,
    type LocalEditLoss,
    localEditWarning,
    type LocalEditStep,
    moveDeltaOf,
    recordsChange,
} from "./localEditStep";

const RENAME: LocalEditStep = { kind: "label", elementId: "Task_1", before: "A", after: "B" };
const PRIORITY: LocalEditStep = {
    kind: "property",
    elementId: "Task_1",
    key: "camunda:jobPriority",
    before: undefined,
    after: "5",
};
const MOVE: LocalEditStep = {
    kind: "move",
    elementId: "Task_1",
    before: { x: 100, y: 80 },
    after: { x: 140, y: 100 },
};
const LABEL_MOVE: LocalEditStep = {
    kind: "move",
    elementId: "EndEvent_1_label",
    before: { x: 360, y: 265 },
    after: { x: 400, y: 285 },
    anchorBefore: { x: 362, y: 222 },
};
const RESIZE: LocalEditStep = {
    kind: "resize",
    elementId: "Task_1",
    before: { x: 100, y: 80, width: 100, height: 80 },
    after: { x: 100, y: 80, width: 160, height: 100 },
};
const WAYPOINTS: LocalEditStep = {
    kind: "waypoints",
    elementId: "Flow_3",
    before: [
        { x: 280, y: 145 },
        { x: 280, y: 240 },
    ],
    after: [
        { x: 280, y: 145 },
        { x: 280, y: 200 },
        { x: 362, y: 240 },
    ],
};

const found = (value: LocalEditStep["before"], anchor?: { x: number; y: number }) =>
    ({ kind: "found", value, anchor }) as LiveEditValue;

function lossOf(step: LocalEditStep, reason: LocalEditLoss["reason"]): LocalEditAcrossImport {
    return {
        kind: "drop",
        loss: {
            kind: "localEdit",
            edit: step.kind,
            elementId: step.elementId,
            key: step.kind === "property" ? step.key : undefined,
            text:
                step.kind === "label" || step.kind === "property"
                    ? step.after?.toString()
                    : undefined,
            reason,
        },
    };
}

describe("localEditAcrossImport", () => {
    it.each<{
        name: string;
        step: LocalEditStep;
        live: LiveEditValue;
        decision: LocalEditAcrossImport;
    }>([
        {
            name: "a rename the peer did not touch",
            step: RENAME,
            live: found("A"),
            decision: { kind: "apply" },
        },
        {
            name: "a rename the document already holds",
            step: RENAME,
            live: found("B"),
            decision: { kind: "alreadyThere" },
        },
        {
            name: "a rename of a label the peer changed",
            step: RENAME,
            live: found("P"),
            decision: lossOf(RENAME, "changed"),
        },
        {
            name: "a rename of a removed element",
            step: RENAME,
            live: { kind: "gone" },
            decision: lossOf(RENAME, "gone"),
        },
        {
            name: "a rename after a failed re-import",
            step: RENAME,
            live: { kind: "failed" },
            decision: lossOf(RENAME, "failed"),
        },
        {
            name: "a property set where it was unset",
            step: PRIORITY,
            live: found(undefined),
            decision: { kind: "apply" },
        },
        {
            name: "a property the document already holds",
            step: PRIORITY,
            live: found("5"),
            decision: { kind: "alreadyThere" },
        },
        {
            name: "a property the peer set too",
            step: PRIORITY,
            live: found("7"),
            decision: lossOf(PRIORITY, "changed"),
        },
        {
            name: "a property the peer set to an empty text",
            step: PRIORITY,
            live: found(""),
            decision: lossOf(PRIORITY, "changed"),
        },
        {
            name: "a move of a shape the peer left",
            step: MOVE,
            live: found({ x: 100, y: 80 }),
            decision: { kind: "apply" },
        },
        {
            name: "a move the document already holds",
            step: MOVE,
            live: found({ x: 140, y: 100 }),
            decision: { kind: "alreadyThere" },
        },
        {
            name: "a move of a shape the peer moved",
            step: MOVE,
            live: found({ x: 100, y: 90 }),
            decision: lossOf(MOVE, "changed"),
        },
        {
            name: "a label move whose owner the peer moved, label and all",
            step: LABEL_MOVE,
            live: found({ x: 380, y: 265 }, { x: 382, y: 222 }),
            decision: { kind: "apply" },
        },
        {
            name: "a label move the document holds beside a moved owner",
            step: LABEL_MOVE,
            live: found({ x: 420, y: 285 }, { x: 382, y: 222 }),
            decision: { kind: "alreadyThere" },
        },
        {
            name: "a label the peer moved on its own",
            step: LABEL_MOVE,
            live: found({ x: 300, y: 265 }, { x: 362, y: 222 }),
            decision: lossOf(LABEL_MOVE, "changed"),
        },
        {
            name: "a label move whose owner is gone",
            step: LABEL_MOVE,
            live: found({ x: 360, y: 265 }),
            decision: lossOf(LABEL_MOVE, "gone"),
        },
        {
            name: "a resize of a shape the peer left",
            step: RESIZE,
            live: found({ x: 100, y: 80, width: 100, height: 80 }),
            decision: { kind: "apply" },
        },
        {
            name: "a resize of a shape the peer moved",
            step: RESIZE,
            live: found({ x: 120, y: 80, width: 100, height: 80 }),
            decision: lossOf(RESIZE, "changed"),
        },
        {
            name: "waypoints of a flow the peer left",
            step: WAYPOINTS,
            live: found([
                { x: 280, y: 145 },
                { x: 280, y: 240 },
            ]),
            decision: { kind: "apply" },
        },
        {
            name: "waypoints the document already holds",
            step: WAYPOINTS,
            live: found(WAYPOINTS.after),
            decision: { kind: "alreadyThere" },
        },
        {
            name: "waypoints of a flow the peer re-routed",
            step: WAYPOINTS,
            live: found([
                { x: 280, y: 145 },
                { x: 300, y: 240 },
            ]),
            decision: lossOf(WAYPOINTS, "changed"),
        },
        {
            name: "waypoints of a flow the peer shortened",
            step: WAYPOINTS,
            live: found([{ x: 280, y: 145 }]),
            decision: lossOf(WAYPOINTS, "changed"),
        },
    ])("$name", ({ step, live, decision }) => {
        expect(localEditAcrossImport(step, live)).toEqual(decision);
    });
});

describe("recordsChange", () => {
    it.each<{ name: string; step: LocalEditStep; changes: boolean }>([
        { name: "a rename", step: RENAME, changes: true },
        { name: "a rename to the same text", step: { ...RENAME, after: "A" }, changes: false },
        { name: "a move", step: MOVE, changes: true },
        { name: "a move back to the start", step: { ...MOVE, after: MOVE.before }, changes: false },
        {
            name: "a resize to the same bounds",
            step: { ...RESIZE, after: RESIZE.before },
            changes: false,
        },
        {
            name: "the same waypoints",
            step: { ...WAYPOINTS, after: WAYPOINTS.before },
            changes: false,
        },
    ])("$name: $changes", ({ step, changes }) => {
        expect(recordsChange(step)).toBe(changes);
    });
});

describe("moveDeltaOf", () => {
    it("is the step's own shift", () => {
        expect(moveDeltaOf(MOVE)).toEqual({ x: 40, y: 20 });
    });
});

describe("localEditWarning", () => {
    it.each<{ name: string; loss: LocalEditLoss; warning: string }>([
        {
            name: "a rename the peer overwrote",
            loss: {
                kind: "localEdit",
                edit: "label",
                elementId: "Task_1",
                text: "B",
                reason: "changed",
            },
            warning: 'Dropped your rename of Task_1 to "B": a peer changed that label',
        },
        {
            name: "a property of a removed element",
            loss: {
                kind: "localEdit",
                edit: "property",
                elementId: "Task_1",
                key: "camunda:jobPriority",
                text: "5",
                reason: "gone",
            },
            warning:
                'Dropped your camunda:jobPriority "5" on Task_1: the re-imported diagram no longer has Task_1',
        },
        {
            name: "a move after a failed re-import",
            loss: { kind: "localEdit", edit: "move", elementId: "Task_1", reason: "failed" },
            warning: "Dropped your move of Task_1: the re-import failed",
        },
        {
            name: "a resize the peer overwrote",
            loss: { kind: "localEdit", edit: "resize", elementId: "Task_1", reason: "changed" },
            warning: "Dropped your resize of Task_1: a peer changed its bounds",
        },
        {
            name: "waypoints the peer overwrote",
            loss: { kind: "localEdit", edit: "waypoints", elementId: "Flow_1", reason: "changed" },
            warning: "Dropped your waypoints of Flow_1: a peer changed its waypoints",
        },
        {
            name: "a cleared property",
            loss: {
                kind: "localEdit",
                edit: "property",
                elementId: "Task_1",
                key: "name",
                reason: "changed",
            },
            warning: "Dropped your name on Task_1: a peer changed that property",
        },
    ])("$name", ({ loss, warning }) => {
        expect(localEditWarning(loss)).toBe(warning);
    });
});
