import { describe, expect, it } from "vitest";

import {
    generateLargeC7Model,
    largeModelPresets,
} from "../../../../scripts/perf/largeBpmnModel.mjs";
import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    appendedTaskId,
    CROSSING_KINDS,
    exponentialTimes,
    mulberry32,
    OP_KINDS,
    parseSeeds,
    planRun,
    planSteps,
    scheduleDigest,
    type TargetFocus,
    TIMED_MIX,
    type TimedOp,
} from "./crossingSchedule";
import { type ModelGraph, modelGraph } from "./modelGraph";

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

describe("planRun", () => {
    const MEDIUM = modelGraph(generateLargeC7Model(largeModelPresets[500]).xml);
    const run = (focus: TargetFocus, seed = 1, graph = MEDIUM) =>
        planRun({
            seed,
            graph,
            people: 4,
            durationMs: 600_000,
            localMeanMs: 3_000,
            peerMeanMs: 3_000,
            focus,
        });

    it("plans each person's ops at their rate, in time order, tagged by person", () => {
        const ops = run("uniform");
        const local = ops.filter((op) => op.actor === 0);

        expect(ops.map((op) => op.at)).toEqual([...ops.map((op) => op.at)].sort((a, b) => a - b));
        expect(local.map((op) => op.tag).slice(0, 3)).toEqual(["L1", "L2", "L3"]);
        expect(ops.find((op) => op.actor === 2)?.tag).toBe("P2_1");
        expect(local.length).toBeGreaterThan(150);
        expect(local.length).toBeLessThan(250);
    });

    it("keeps a person's arrival times as the rename-only runs drew them", () => {
        const times = exponentialTimes(mulberry32(1 * 7919 + 1), 3_000, 600_000);

        expect(
            run("uniform")
                .filter((op) => op.actor === 0)
                .map((op) => op.at),
        ).toEqual(times);
    });

    it("draws the kinds by the mix's weights", () => {
        const ops = run("uniform");
        const share = (kind: string) => ops.filter((op) => op.kind === kind).length / ops.length;
        const total = Object.values(TIMED_MIX).reduce((sum, weight) => sum + weight, 0);

        expect(share("rename")).toBeCloseTo(TIMED_MIX.rename / total, 1);
        expect(share("move")).toBeCloseTo(TIMED_MIX.move / total, 1);
        expect(share("remove")).toBeGreaterThan(0);
    });

    it("plans only the kinds a mix names", () => {
        const ops = planRun({
            seed: 1,
            graph: GRAPH,
            people: 2,
            durationMs: 60_000,
            localMeanMs: 3_000,
            peerMeanMs: 3_000,
            mix: { rename: 1 },
        });

        expect(new Set(ops.map((op) => op.kind))).toEqual(new Set(["rename"]));
    });

    it("removes only a task its person appended before and targets the kind's elements", () => {
        const nodes = new Set(MEDIUM.nodes.map((node) => node.id));
        const flows = new Set(MEDIUM.flows.map((flow) => flow.id));
        const appended = new Set<string>();
        for (const op of run("clustered")) {
            if (op.kind === "remove") {
                expect(appended.has(`${op.actor} ${op.target}`)).toBe(true);
                appended.delete(`${op.actor} ${op.target}`);
            } else if (op.kind === "waypoint") expect(flows).toContain(op.target);
            else expect(nodes).toContain(op.target);
            if (op.kind === "append") appended.add(`${op.actor} ${appendedTaskId(op.tag)}`);
        }
    });

    it("draws clustered targets near each other's recent ones, uniform ones apart", () => {
        const near = (ops: readonly TimedOp[]) => {
            const pairs = ops
                .slice(1)
                .map((op, index) => ({ op, previous: ops[index] }))
                .filter(({ op, previous }) => op.actor !== previous.actor);
            const close = pairs.filter(({ op, previous }) =>
                withinHops(MEDIUM, previous.target, 4).has(op.target),
            );
            return close.length / pairs.length;
        };
        const [clustered, uniform] = [near(run("clustered")), near(run("uniform"))];

        expect(uniform).toBeLessThan(0.03);
        expect(clustered).toBeGreaterThan(5 * uniform);
    });

    it("plans the same run for a seed, and another for another seed or focus", () => {
        const digest = (ops: readonly TimedOp[]) => scheduleDigest(ops);

        expect(digest(run("clustered"))).toBe(digest(run("clustered")));
        expect(digest(run("clustered", 2))).not.toBe(digest(run("clustered")));
        expect(digest(run("uniform"))).not.toBe(digest(run("clustered")));
    });
});

function withinHops(graph: ModelGraph, from: string, hops: number): Set<string> {
    const reached = new Set([from]);
    let edge = [from];
    for (let hop = 0; hop < hops; hop++) {
        edge = edge.flatMap((id) => [...graph.neighbours(id)].filter((next) => !reached.has(next)));
        for (const id of edge) reached.add(id);
    }
    return reached;
}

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
