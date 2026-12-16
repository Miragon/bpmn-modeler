import { describe, expect, it } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    CROSSING_KINDS,
    exponentialTimes,
    mulberry32,
    OP_KINDS,
    parseSeeds,
    planSteps,
    scheduleDigest,
} from "./crossingSchedule";
import { modelGraph } from "./modelGraph";

const GRAPH = modelGraph(C7_ORDER_PROCESS_XML);

describe("planSteps", () => {
    const steps = planSteps({ seed: 1, graph: GRAPH, people: 4 });

    it("meets every local op kind with every crossing kind once", () => {
        const pairs = steps.map((step) => `${step.local.kind}/${step.crossing}`).sort();

        expect(pairs).toEqual(
            OP_KINDS.flatMap((kind) =>
                CROSSING_KINDS.map((crossing) => `${kind}/${crossing}`),
            ).sort(),
        );
    });

    it("removes only a task its actor appended in an earlier step", () => {
        const appended = new Set<string>();
        for (const op of steps.flatMap((step) => [step.local, step.peer])) {
            if (op.kind === "remove") {
                expect(appended.has(`${op.actor} ${op.target}`)).toBe(true);
                appended.delete(`${op.actor} ${op.target}`);
            }
            if (op.kind === "append") appended.add(`${op.actor} Task_${op.tag}`);
        }
    });

    it("targets elements of the kind each op edits", () => {
        const nodes = new Set(GRAPH.nodes.map((node) => node.id));
        const flows = new Set(GRAPH.flows.map((flow) => flow.id));
        for (const op of steps.flatMap((step) => [step.local, step.peer])) {
            if (op.kind === "waypoint") expect(flows).toContain(op.target);
            else if (op.kind !== "remove") expect(nodes).toContain(op.target);
            expect(Math.sign(op.dy)).toBe(op.actor === 0 ? 1 : -1);
        }
    });

    it("plans the same steps for the same seed and others for another", () => {
        expect(scheduleDigest(planSteps({ seed: 1, graph: GRAPH, people: 4 }))).toBe(
            scheduleDigest(steps),
        );
        expect(scheduleDigest(planSteps({ seed: 2, graph: GRAPH, people: 4 }))).not.toBe(
            scheduleDigest(steps),
        );
        expect(scheduleDigest(steps)).toBe("fcc5a714");
    });
});

describe("parseSeeds", () => {
    it.each([
        ["1,2,3", [1, 2, 3]],
        ["0-3", [0, 1, 2, 3]],
        ["5, 7-8", [5, 7, 8]],
        ["4-3", []],
    ])("reads %s", (text, seeds) => {
        expect(parseSeeds(text)).toEqual(seeds);
    });
});

describe("seeded randomness", () => {
    it("repeats a sequence for a seed", () => {
        const [a, b] = [mulberry32(7), mulberry32(7)];

        expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    });

    it("spaces arrivals by the mean and stops at the duration", () => {
        const times = exponentialTimes(mulberry32(1), 100, 100_000);

        expect(times.at(-1)).toBeLessThan(100_000);
        expect(times.length).toBeGreaterThan(800);
        expect(times.length).toBeLessThan(1_200);
    });
});
