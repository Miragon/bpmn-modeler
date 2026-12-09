import EventBus from "diagram-js/lib/core/EventBus";
import { describe, expect, it } from "vitest";
import { DisposableStore } from "@miragon/bpmn-modeler-types";

import type { LocalInputLoss } from "../domain/localInputLoss";
import { type CapturedInput, ImportCarry, type ImportCarryParticipant } from "./importCarry";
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
            return { losses };
        },
    } satisfies ImportCarryParticipant;
}

/** Captures nothing it loses and logs when the import resumes it. */
function carrier(log: string[], name: string, lostOnResume: LocalInputLoss[] = []) {
    return {
        capture: (): CapturedInput => {
            log.push(`${name} captured`);
            return {
                losses: [],
                resume: () => {
                    log.push(`${name} resumed`);
                    return lostOnResume;
                },
            };
        },
    } satisfies ImportCarryParticipant;
}

function carrying(participants: readonly ImportCarryParticipant[]) {
    const eventBus = new EventBus();
    const store = new DisposableStore();
    const { reporter, warnings, errors } = recordingReporter();
    const carry = new ImportCarry(participants, reporter);
    carry.listen(store, eventBus);
    return { eventBus, store, warnings, errors, carry };
}

const MOVE_LOST: LocalInputLoss = { kind: "gesture", drag: "shape.move", elementId: "Task_1" };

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
                capture: (): CapturedInput => {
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

describe("ImportCarry across an import", () => {
    it("resumes each carried input once, after the import, in the participants' order", async () => {
        const log: string[] = [];
        const { eventBus, carry } = carrying([carrier(log, "panel"), carrier(log, "gesture")]);

        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
            log.push("imported");
        });

        expect(log).toEqual([
            "panel captured",
            "gesture captured",
            "imported",
            "panel resumed",
            "gesture resumed",
        ]);
    });

    it("reports what a participant could not put back", async () => {
        const { eventBus, carry, warnings } = carrying([carrier([], "gesture", [MOVE_LOST])]);

        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
        });

        expect(warnings).toEqual([
            "Ended your move of Task_1: the re-imported diagram no longer has Task_1",
        ]);
    });

    it("resumes after an import that fails once it cleared the diagram, and rethrows", async () => {
        const log: string[] = [];
        const failure = new Error("import failed");
        const { eventBus, carry } = carrying([carrier(log, "gesture")]);

        await expect(
            carry.carryAcross(async () => {
                eventBus.fire("diagram.clear");
                throw failure;
            }),
        ).rejects.toBe(failure);

        expect(log).toEqual(["gesture captured", "gesture resumed"]);
    });

    it("reports a failing resume and still resumes the next participant", async () => {
        const log: string[] = [];
        const failure = new Error("resume broke");
        const { eventBus, carry, errors } = carrying([
            {
                capture: () => ({
                    losses: [],
                    resume: () => {
                        throw failure;
                    },
                }),
            },
            carrier(log, "label"),
        ]);

        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
        });

        expect(errors).toEqual([failure]);
        expect(log).toEqual(["label captured", "label resumed"]);
    });

    it("drops the carried input when the import replaces the document", async () => {
        const log: string[] = [];
        const { eventBus, carry } = carrying([carrier(log, "gesture")]);

        await carry.discardAcross(async () => {
            eventBus.fire("diagram.clear");
        });
        await carry.carryAcross(async () => {});

        expect(log).toEqual(["gesture captured"]);
    });

    it("resumes nothing a clear outside the entry points captured", async () => {
        const log: string[] = [];
        const { eventBus, carry } = carrying([carrier(log, "gesture")]);

        // A direct importXML, then a re-import whose parse fails before it clears.
        eventBus.fire("diagram.clear");
        await expect(
            carry.carryAcross(async () => {
                throw new Error("unparsable");
            }),
        ).rejects.toThrow("unparsable");

        expect(log).toEqual(["gesture captured"]);
    });

    it("resumes each capture only once", async () => {
        const log: string[] = [];
        const { eventBus, carry } = carrying([carrier(log, "gesture")]);

        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
        });
        await carry.carryAcross(async () => {});

        expect(log).toEqual(["gesture captured", "gesture resumed"]);
    });
});

describe("panelInputParticipant", () => {
    it("drops the input waiting in the panel and names each value, its element and its field", () => {
        const pendingInput = {
            cancel: () => [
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

        expect(panelInputParticipant(pendingInput).capture()).toEqual({
            losses: [
                { kind: "panelInput", elementId: "Task_1", field: "name", text: "Approve invoice" },
                { kind: "panelInput", elementId: "Task_1", field: "priority", text: "5" },
                { kind: "panelInput", elementId: undefined, field: undefined, text: "Check" },
            ],
        });
    });
});
