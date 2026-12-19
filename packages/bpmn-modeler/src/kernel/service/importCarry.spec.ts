import EventBus from "diagram-js/lib/core/EventBus";
import { describe, expect, it } from "vitest";
import { DisposableStore } from "@miragon/bpmn-modeler-types";

import type { LocalInputLoss } from "../domain/localInputLoss";
import type { LostEditReport } from "../domain/lostEdit";
import {
    type CapturedInput,
    ImportCarry,
    type ImportCarryParticipant,
    type ShownElementNames,
} from "./importCarry";
import type { SurfaceReporter } from "./reporting";

// diagram-js's own listeners on `diagram.clear`: Selection's reset and Canvas#_clear.
const SELECTION_RESET_PRIORITY = 1000;
const CANVAS_CLEAR_PRIORITY = 500;

function recordingReporter() {
    const lost: LostEditReport[] = [];
    const errors: unknown[] = [];
    const reporter: Pick<SurfaceReporter, "reportLostEdit" | "reportError"> = {
        reportLostEdit: (report) => lost.push(report),
        reportError: (error) => errors.push(error),
    };
    return { reporter, lost, errors };
}

/** The names a diagram shows, which a test changes as a re-import would. */
class DiagramNames implements ShownElementNames {
    constructor(public names: Record<string, string>) {}

    snapshot(): ReadonlyMap<string, string> {
        return new Map(Object.entries(this.names));
    }

    nameOf(elementId: string): string | undefined {
        return this.names[elementId];
    }
}

function participant(log: string[], name: string) {
    return {
        capture: (): CapturedInput => {
            log.push(name);
            return {};
        },
    } satisfies ImportCarryParticipant;
}

/** Logs when it captures and when the import resumes it, with the import's outcome. */
function carrier(log: string[], name: string, lostOnResume: LocalInputLoss[] = []) {
    return {
        capture: (): CapturedInput => {
            log.push(`${name} captured`);
            return {
                resume: (outcome) => {
                    log.push(`${name} resumed after ${outcome}`);
                    return lostOnResume;
                },
            };
        },
    } satisfies ImportCarryParticipant;
}

function carrying(participants: readonly ImportCarryParticipant[], names = new DiagramNames({})) {
    const eventBus = new EventBus();
    const store = new DisposableStore();
    const { reporter, lost, errors } = recordingReporter();
    const carry = new ImportCarry(participants, reporter, names);
    carry.listen(store, eventBus);
    const warnings = (): string[] => lost.map((report) => report.warning);
    return { eventBus, store, lost, warnings, errors, carry, names };
}

const MOVE_LOST: LocalInputLoss = {
    kind: "gesture",
    drag: "shape.move",
    elementId: "Task_1",
    reason: "gone",
};
const PANEL_INPUT_LOST: LocalInputLoss = {
    kind: "panelInput",
    elementId: "Task_1",
    field: "name",
    text: "Approve",
    reason: "imported",
};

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
            "panel resumed after imported",
            "gesture resumed after imported",
        ]);
    });

    it("reports each input a participant could not put back as one warning line", async () => {
        const { eventBus, carry, warnings } = carrying([
            carrier([], "panel", [PANEL_INPUT_LOST]),
            carrier([], "gesture", [MOVE_LOST]),
        ]);

        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
        });

        expect(warnings()).toEqual([
            'Dropped "Approve" typed into the name field of Task_1: the diagram was re-imported before it was applied',
            "Ended your move of Task_1: the re-imported diagram no longer has Task_1",
        ]);
    });

    it("reports the losses of a resume that settles after the re-import", async () => {
        let settle: (losses: readonly LocalInputLoss[]) => void = () => {};
        const { eventBus, carry, warnings } = carrying([
            { capture: () => ({ resume: () => new Promise((resolve) => (settle = resolve)) }) },
        ]);

        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
        });
        expect(warnings()).toEqual([]);
        settle([PANEL_INPUT_LOST]);
        await Promise.resolve();

        expect(warnings()).toEqual([
            'Dropped "Approve" typed into the name field of Task_1: the diagram was re-imported before it was applied',
        ]);
    });

    it("resumes the later participants without waiting for an asynchronous resume", async () => {
        const log: string[] = [];
        const { eventBus, carry } = carrying([
            { capture: () => ({ resume: () => new Promise<never>(() => {}) }) },
            carrier(log, "label"),
        ]);

        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
        });

        expect(log).toEqual(["label captured", "label resumed after imported"]);
    });

    it("reports a rejected asynchronous resume as an error", async () => {
        const failure = new Error("restore broke");
        const { eventBus, carry, errors } = carrying([
            { capture: () => ({ resume: () => Promise.reject(failure) }) },
        ]);

        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
        });
        await Promise.resolve();

        expect(errors).toEqual([failure]);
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

        expect(log).toEqual(["gesture captured", "gesture resumed after failed"]);
    });

    it("reports a failing resume and still resumes the next participant", async () => {
        const log: string[] = [];
        const failure = new Error("resume broke");
        const { eventBus, carry, errors } = carrying([
            {
                capture: () => ({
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
        expect(log).toEqual(["label captured", "label resumed after imported"]);
    });

    it("drops the carried input without a warning when the import replaces the document", async () => {
        const log: string[] = [];
        const { eventBus, carry, warnings } = carrying([carrier(log, "panel", [PANEL_INPUT_LOST])]);

        await carry.discardAcross(async () => {
            eventBus.fire("diagram.clear");
        });
        await carry.carryAcross(async () => {});

        expect(log).toEqual(["panel captured"]);
        expect(warnings()).toEqual([]);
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

        expect(log).toEqual(["gesture captured", "gesture resumed after imported"]);
    });
});

describe("ImportCarry naming a lost edit's element", () => {
    const LABEL_LOST: LocalInputLoss = {
        kind: "labelEdit",
        elementId: "Task_1",
        text: "Ship it",
        reason: "changed",
    };

    it("names the element as it was before the import, though the import renamed it", async () => {
        const names = new DiagramNames({ Task_1: "Check order" });
        const { eventBus, carry, lost } = carrying([carrier([], "label", [LABEL_LOST])], names);

        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
            names.names = { Task_1: "Verify order" };
        });

        expect(lost).toEqual([
            expect.objectContaining({
                elementId: "Task_1",
                elementName: "Check order",
                text: "Ship it",
            }),
        ]);
    });

    it("names the element as the import drew it when it had no name before", async () => {
        const names = new DiagramNames({});
        const { eventBus, carry, lost } = carrying([carrier([], "label", [LABEL_LOST])], names);

        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
            names.names = { Task_1: "Verify order" };
        });

        expect(lost.map((report) => report.elementName)).toEqual(["Verify order"]);
    });

    it("names a late loss as its own import's diagram had it, after a newer import", async () => {
        let settle: (losses: readonly LocalInputLoss[]) => void = () => {};
        const names = new DiagramNames({ Task_1: "Check order" });
        const { eventBus, carry, lost } = carrying(
            [{ capture: () => ({ resume: () => new Promise((resolve) => (settle = resolve)) }) }],
            names,
        );
        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
            names.names = { Task_1: "Verify order" };
        });
        const settleFirst = settle;
        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
            names.names = { Task_1: "Approve order" };
        });

        settleFirst([LABEL_LOST]);
        await Promise.resolve();

        expect(lost.map((report) => report.elementName)).toEqual(["Check order"]);
    });

    it("reads the names before a participant's capture changes them", async () => {
        const names = new DiagramNames({ Task_1: "Check order" });
        const { eventBus, carry, lost } = carrying(
            [
                {
                    capture: (): CapturedInput => {
                        names.names = { Task_1: "Ship it" };
                        return { resume: () => [LABEL_LOST] };
                    },
                },
            ],
            names,
        );

        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
        });

        expect(lost.map((report) => report.elementName)).toEqual(["Check order"]);
    });

    it("captures and reports when the names before the clear cannot be read, naming the element as the import drew it", async () => {
        const failure = new Error("names broke");
        const names = new DiagramNames({});
        names.snapshot = () => {
            throw failure;
        };
        const log: string[] = [];
        const { eventBus, carry, lost, errors } = carrying(
            [carrier(log, "label", [LABEL_LOST])],
            names,
        );

        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
            names.names = { Task_1: "Verify order" };
        });

        expect(log).toEqual(["label captured", "label resumed after imported"]);
        expect(errors).toEqual([failure]);
        expect(lost).toEqual([
            expect.objectContaining({ elementId: "Task_1", elementName: "Verify order" }),
        ]);
    });
});

describe("ImportCarry when the editor ends the held input", () => {
    it("takes every input out and reports what each could not keep, as after a failed re-import", () => {
        const log: string[] = [];
        const { carry, lost } = carrying(
            [carrier(log, "panel input", [PANEL_INPUT_LOST]), carrier(log, "gesture", [MOVE_LOST])],
            new DiagramNames({ Task_1: "Check order" }),
        );

        carry.endHeldInput();

        expect(log).toEqual([
            "panel input captured",
            "gesture captured",
            "panel input resumed after failed",
            "gesture resumed after failed",
        ]);
        expect(lost.map((report) => [report.edit, report.elementName])).toEqual([
            ["panelInput", "Check order"],
            ["gesture", "Check order"],
        ]);
    });

    it("leaves input kept while locked open, and still carries it across the next import", async () => {
        const log: string[] = [];
        const label = { ...carrier(log, "label"), keptWhileLocked: true };
        const { carry, eventBus } = carrying([carrier(log, "gesture", [MOVE_LOST]), label]);

        carry.endHeldInput();
        await carry.carryAcross(async () => {
            eventBus.fire("diagram.clear");
        });

        expect(log).toEqual([
            "gesture captured",
            "gesture resumed after failed",
            "gesture captured",
            "label captured",
            "gesture resumed after imported",
            "label resumed after imported",
        ]);
    });

    it("reports nothing when no input is held", () => {
        const log: string[] = [];
        const { carry, lost } = carrying([participant(log, "label")]);

        carry.endHeldInput();

        expect(log).toEqual(["label"]);
        expect(lost).toEqual([]);
    });
});
