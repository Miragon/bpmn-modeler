import EventBus from "diagram-js/lib/core/EventBus";
import { describe, expect, it } from "vitest";
import { DisposableStore } from "@miragon/bpmn-modeler-types";

import type { LocalInputLoss } from "../domain/localInputLoss";
import { ImportCarry, type ImportCarryParticipant } from "./importCarry";
import { panelInputParticipant } from "./panelInputCarry";
import type { SurfaceReporter } from "./reporting";

// diagram-js's own listeners on `diagram.clear`: Selection's reset and Canvas#_clear.
const SELECTION_RESET_PRIORITY = 1000;
const CANVAS_CLEAR_PRIORITY = 500;

function recordingReporter() {
    const warnings: string[] = [];
    const errors: unknown[] = [];
    const reporter: SurfaceReporter = {
        warn: (message) => warnings.push(message),
        reportError: (error) => errors.push(error),
    };
    return { reporter, warnings, errors };
}

function participant(log: string[], name: string, losses: LocalInputLoss[] = []) {
    return {
        capture: () => {
            log.push(name);
            return losses;
        },
    } satisfies ImportCarryParticipant;
}

function carrying(participants: readonly ImportCarryParticipant[]) {
    const eventBus = new EventBus();
    const store = new DisposableStore();
    const { reporter, warnings, errors } = recordingReporter();
    new ImportCarry(participants, reporter).listen(store, eventBus);
    return { eventBus, store, warnings, errors };
}

describe("ImportCarry", () => {
    it("captures the user's input when an import clears the diagram, before diagram-js resets anything", () => {
        const log: string[] = [];
        const { eventBus } = carrying([participant(log, "panel input")]);
        eventBus.on("diagram.clear", SELECTION_RESET_PRIORITY, () => {
            log.push("selection reset");
        });
        eventBus.on("diagram.clear", CANVAS_CLEAR_PRIORITY, () => {
            log.push("canvas cleared");
        });

        eventBus.fire("diagram.clear");

        expect(log).toEqual(["panel input", "selection reset", "canvas cleared"]);
    });

    it("reports each input it could not carry as one warning line", () => {
        const { eventBus, warnings } = carrying([
            participant([], "panel input", [
                { kind: "panelInput", elementId: "Task_1", field: "name", text: "Approve" },
                { kind: "panelInput", elementId: "Task_1", field: "documentation", text: "Check" },
            ]),
        ]);

        eventBus.fire("diagram.clear");

        expect(warnings).toEqual([
            'Dropped "Approve" typed into the name field of Task_1: the diagram was re-imported before it was applied',
            'Dropped "Check" typed into the documentation field of Task_1: the diagram was re-imported before it was applied',
        ]);
    });

    it("asks the participants in their order and reports a failing one without holding back the clear", () => {
        const log: string[] = [];
        const failure = new Error("participant broke");
        const { eventBus, errors } = carrying([
            participant(log, "first"),
            {
                capture: () => {
                    throw failure;
                },
            },
            participant(log, "third"),
        ]);
        eventBus.on("diagram.clear", CANVAS_CLEAR_PRIORITY, () => {
            log.push("canvas cleared");
        });

        eventBus.fire("diagram.clear");

        expect(log).toEqual(["first", "third", "canvas cleared"]);
        expect(errors).toEqual([failure]);
    });

    it("captures nothing once its store is disposed", () => {
        const log: string[] = [];
        const { eventBus, store } = carrying([participant(log, "panel input")]);

        store.dispose();
        eventBus.fire("diagram.clear");

        expect(log).toEqual([]);
    });
});

describe("panelInputParticipant", () => {
    it("drops the input waiting in the panel and names each value, its element and its field", () => {
        const pendingInput = {
            cancelPendingInput: () => [
                {
                    args: ["Approve invoice"],
                    origin: { elementId: "Task_1", fieldId: "name" },
                    text: "Approve invoice",
                },
                {
                    args: [{ value: "5" }],
                    origin: { elementId: "Task_1", fieldId: "priority" },
                    text: "5",
                },
                { args: [{ unread: true }], origin: undefined, text: "Check" },
            ],
        };

        expect(panelInputParticipant(pendingInput).capture()).toEqual([
            { kind: "panelInput", elementId: "Task_1", field: "name", text: "Approve invoice" },
            { kind: "panelInput", elementId: "Task_1", field: "priority", text: "5" },
            { kind: "panelInput", elementId: undefined, field: undefined, text: "Check" },
        ]);
    });
});
