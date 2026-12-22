import EventBus from "diagram-js/lib/core/EventBus";
import { describe, expect, it, vi } from "vitest";

import { DIAGRAM_PATCHED } from "@miragon/bpmn-modeler-types/domain";

import { SimulationRun } from "./simulationRun";

type Listener = (event: object) => void;

class FakeEventBus {
    private readonly listeners = new Map<string, Listener[]>();

    on<Event>(event: string, listener: (event: Event) => void): void {
        this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener as Listener]);
    }

    fire(event: string, payload: object = {}): void {
        this.listeners.get(event)?.forEach((listener) => listener(payload));
    }
}

interface Scope {
    parent?: Scope | null;
    element?: { type: string };
    running?: boolean;
    colors?: { primary?: string };
}

const task = (name: string) => ({ id: name, type: "bpmn:Task", businessObject: { name } });

function setup() {
    const eventBus = new FakeEventBus();
    let speed = 1;
    const startAction = vi.fn();
    const services: Record<string, unknown> = {
        toggleMode: {
            toggleMode: vi.fn((active: boolean) =>
                eventBus.fire("tokenSimulation.toggleMode", { active }),
            ),
        },
        pauseSimulation: { toggle: vi.fn() },
        resetSimulation: { resetSimulation: vi.fn() },
        animation: {
            getAnimationSpeed: () => speed,
            setAnimationSpeed: vi.fn((next: number) => {
                speed = next;
                eventBus.fire("tokenSimulation.animationSpeedChanged", { speed: next });
            }),
        },
        scopeFilter: { isShown: () => true },
        elementRegistry: {
            filter: (test: (element: object) => boolean) =>
                [
                    {
                        id: "Start_Timer",
                        type: "bpmn:StartEvent",
                        x: 10,
                        parent: { type: "bpmn:Process" },
                        businessObject: { eventDefinitions: [{}] },
                    },
                    {
                        id: "Start_Order",
                        type: "bpmn:StartEvent",
                        x: 50,
                        parent: { type: "bpmn:Process" },
                        businessObject: {},
                    },
                    {
                        id: "Start_Sub",
                        type: "bpmn:StartEvent",
                        x: 0,
                        parent: { type: "bpmn:SubProcess" },
                        businessObject: {},
                    },
                ].filter(test),
        },
        contextPads: {
            getHandlers: (element: { id: string }) => [
                {
                    createContextPads: () => ({
                        action: (contexts: unknown[]) => startAction(element.id, contexts),
                        contexts: () => [{ scope: "root" }],
                    }),
                },
            ],
        },
    };
    const injector = { get: <T>(name: string) => (services[name] ?? null) as T | null };
    const run = new SimulationRun(eventBus, injector);
    const instance = (overrides: Scope = {}): Scope => {
        const scope: Scope = { running: true, colors: { primary: "#123456" }, ...overrides };
        eventBus.fire("tokenSimulation.simulator.createScope", { scope });
        return scope;
    };
    return { eventBus, run, services, startAction, instance };
}

describe("a simulation run", () => {
    it("follows the toggle, and starts over each time", () => {
        const { eventBus, run, instance } = setup();
        eventBus.fire("tokenSimulation.toggleMode", { active: true });
        instance();

        expect(run.state).toMatchObject({ active: true, running: true, canReset: true });
        eventBus.fire("tokenSimulation.toggleMode", { active: false });
        expect(run.state).toMatchObject({ active: false, running: false, canReset: false });
    });

    it.each([
        ["bpmnElement.added", true, [[false], [true]]],
        ["shape.remove", true, [[false], [true]]],
        ["connection.remove", true, [[false], [true]]],
        ["shape.remove", false, []],
        ["elements.changed", true, []],
    ])(
        "starts over on a patch with %s, switched on: %s, as an import has it do",
        (event, active, toggles) => {
            const { eventBus, services } = setup();
            const { toggleMode } = services.toggleMode as { toggleMode: ReturnType<typeof vi.fn> };
            if (active) eventBus.fire("tokenSimulation.toggleMode", { active });

            eventBus.fire(event);
            eventBus.fire(DIAGRAM_PATCHED);
            expect(toggleMode.mock.calls).toEqual(toggles);

            eventBus.fire(DIAGRAM_PATCHED);
            expect(toggleMode.mock.calls).toEqual(toggles);
        },
    );

    // diagram-js ends an event at the first listener that returns a value.
    it.each(["bpmnElement.added", "shape.remove", "connection.remove"])(
        "lets %s reach the listeners behind it",
        (event) => {
            const eventBus = new EventBus();
            new SimulationRun(eventBus, { get: () => null });
            const behind = vi.fn();
            eventBus.on(event, behind);

            eventBus.fire(event, {});

            expect(behind).toHaveBeenCalledOnce();
        },
    );

    it("runs while one of its process instances runs", () => {
        const { eventBus, run, instance } = setup();
        const first = instance();
        instance({ parent: first });

        first.running = false;
        eventBus.fire("tokenSimulation.simulator.destroyScope");
        expect(run.state.running).toBe(false);
        expect(run.state.canReset).toBe(true);
    });

    it("counts no message flow's scope as an instance", () => {
        const { run, instance } = setup();
        instance({ element: { type: "bpmn:MessageFlow" } });

        expect(run.state).toMatchObject({ running: false, canReset: false });
    });

    it("follows pause, play and reset", () => {
        const { eventBus, run, instance } = setup();
        instance();
        eventBus.fire("tokenSimulation.pauseSimulation");
        expect(run.state.paused).toBe(true);
        eventBus.fire("tokenSimulation.playSimulation");
        expect(run.state.paused).toBe(false);
        eventBus.fire("tokenSimulation.resetSimulation");
        expect(run.state).toMatchObject({
            running: false,
            paused: false,
            canReset: false,
            steps: [],
        });
    });

    it("lists the steps in their instance's colour, a child scope taking its parent's", () => {
        const { eventBus, run, instance } = setup();
        const root = instance();
        eventBus.fire("tokenSimulation.simulator.trace", {
            action: "enter",
            element: task("A"),
            scope: { parent: root },
        });

        expect(run.state.steps).toEqual([
            { number: 1, name: "A", kind: "activity", color: "#123456" },
        ]);
    });

    it("starts at the process's plain start event, and switches the simulation on for it", () => {
        const { run, services, startAction } = setup();
        run.playPause();

        expect(
            (services.toggleMode as { toggleMode: ReturnType<typeof vi.fn> }).toggleMode,
        ).toHaveBeenCalledWith(true);
        expect(startAction).toHaveBeenCalledWith("Start_Order", [{ scope: "root" }]);
    });

    it("starts a process without a start event at its activity without an incoming flow", () => {
        const { run, services, startAction } = setup();
        services.elementRegistry = {
            filter: (test: (element: object) => boolean) =>
                [
                    {
                        id: "Task_Next",
                        type: "bpmn:Task",
                        x: 200,
                        parent: { type: "bpmn:Process" },
                        incoming: [{ type: "bpmn:SequenceFlow" }],
                    },
                    {
                        id: "Task_First",
                        type: "bpmn:UserTask",
                        x: 50,
                        parent: { type: "bpmn:Process" },
                        incoming: [],
                    },
                ].filter(test),
        };
        run.playPause();

        expect(startAction).toHaveBeenCalledWith("Task_First", [{ scope: "root" }]);
    });

    it("records a catch event a signal starts a token in", () => {
        const { eventBus, run, instance } = setup();
        const root = instance();
        eventBus.fire("tokenSimulation.simulator.trace", {
            action: "signal",
            element: { id: "Catch_M", type: "bpmn:IntermediateCatchEvent", businessObject: {} },
            parentScope: root,
            scope: { parent: root },
        });

        expect(run.state.steps.map((step) => step.name)).toEqual(["Catch_M"]);
    });

    it("pauses and resumes a running run instead of starting another", () => {
        const { run, services, startAction, instance } = setup();
        instance();
        run.playPause();

        expect(
            (services.pauseSimulation as { toggle: ReturnType<typeof vi.fn> }).toggle,
        ).toHaveBeenCalledOnce();
        expect(startAction).not.toHaveBeenCalled();
    });

    it("cycles the speed through ½×, 1× and 2×", () => {
        const { run } = setup();
        const speeds = [run.state.speed];
        for (let index = 0; index < 3; index++) {
            run.cycleSpeed();
            speeds.push(run.state.speed);
        }

        expect(speeds).toEqual([1, 2, 0.5, 1]);
    });

    it("resets through the plugin", () => {
        const { run, services } = setup();
        run.reset();

        expect(
            (services.resetSimulation as { resetSimulation: ReturnType<typeof vi.fn> })
                .resetSimulation,
        ).toHaveBeenCalledOnce();
    });

    it("tells its listeners about every change", () => {
        const { eventBus, run } = setup();
        const seen: boolean[] = [];
        run.onChange((state) => seen.push(state.active));
        eventBus.fire("tokenSimulation.toggleMode", { active: true });
        eventBus.fire("tokenSimulation.toggleMode", { active: false });

        expect(seen).toEqual([true, false]);
    });
});
