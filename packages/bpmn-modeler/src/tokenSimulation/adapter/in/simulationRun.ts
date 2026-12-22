import { DIAGRAM_PATCHED } from "@miragon/bpmn-modeler-types/domain";

import {
    SimulationTrail,
    type Trace,
    type TracedElement,
    type TrailStep,
} from "../../domain/simulationTrail";

export interface SimulationRunState {
    /** The simulation is switched on: its controls show, editing is locked. */
    readonly active: boolean;
    /** A process instance is still under way. */
    readonly running: boolean;
    readonly paused: boolean;
    /** An instance was started since the last reset, so Reset has something to clear. */
    readonly canReset: boolean;
    readonly speed: number;
    readonly steps: readonly TrailStep[];
}

interface EventBus {
    on<Event>(event: string, listener: (event: Event) => void): void;
}

interface OptionalInjector {
    get<T>(name: string, strict: false): T | null;
}

interface Scope {
    readonly parent?: Scope | null;
    readonly element?: { readonly type?: string };
    readonly running?: boolean;
    readonly colors?: { readonly primary?: string };
}

interface StartEvent extends TracedElement {
    readonly x?: number;
    readonly incoming?: readonly { readonly type: string }[];
    readonly parent?: { readonly type?: string } | null;
    readonly businessObject?: {
        readonly name?: unknown;
        readonly eventDefinitions?: readonly unknown[];
    };
}

interface StartPad {
    readonly action?: (contexts: unknown[]) => void;
    readonly contexts?: () => { scope: unknown }[];
}

interface ContextPads {
    getHandlers(element: StartEvent): {
        createContextPads(element: StartEvent): StartPad | StartPad[] | undefined;
    }[];
}

const SPEEDS = [0.5, 1, 2] as const;
// Where a process starts: a start event of a process or a pool, not one of a sub-process.
const PROCESS_LEVEL = /^bpmn:(Process|Participant)$/;
// An activity the plugin starts a process at when the process has no start event.
const IMPLICIT_START = /^bpmn:(Task|\w+Task|SubProcess|CallActivity|Transaction)$/;

// Editing is locked while the simulation is on, so only a patched outside change fires these.
const REDRAWN = ["bpmnElement.added", "shape.remove", "connection.remove"] as const;

/**
 * One canvas's token simulation as its controls see it, read from the plugin's events, so the
 * plugin's own keys (`T`, Space, `R`) show here too. Its actions drive the plugin's services.
 */
export class SimulationRun {
    static $inject = ["eventBus", "injector"];

    private readonly trail = new SimulationTrail();

    private readonly listeners: Array<(state: SimulationRunState) => void> = [];

    private instances: Scope[] = [];

    private active = false;

    private running = false;

    private paused = false;

    /** The diagram got or lost a drawn element since the simulation was switched on. */
    private redrawn = false;

    private speed: number;

    constructor(
        eventBus: EventBus,
        private readonly injector: OptionalInjector,
    ) {
        this.speed =
            this.service<{ getAnimationSpeed(): number }>("animation")?.getAnimationSpeed() ?? 1;
        eventBus.on("tokenSimulation.toggleMode", ({ active }: { active: boolean }) => {
            this.active = active;
            this.redrawn = false;
            this.clearRun();
        });
        for (const event of REDRAWN) {
            // A returned value would end the event, unheard by the listeners behind this one.
            eventBus.on(event, () => {
                this.redrawn = this.active;
            });
        }
        eventBus.on(DIAGRAM_PATCHED, () => {
            if (this.redrawn) this.restart();
        });
        eventBus.on("tokenSimulation.resetSimulation", () => this.clearRun());
        eventBus.on("tokenSimulation.playSimulation", () =>
            this.update(() => (this.paused = false)),
        );
        eventBus.on("tokenSimulation.pauseSimulation", () =>
            this.update(() => (this.paused = true)),
        );
        eventBus.on("tokenSimulation.animationSpeedChanged", ({ speed }: { speed: number }) =>
            this.update(() => (this.speed = speed)),
        );
        eventBus.on("tokenSimulation.simulator.createScope", ({ scope }: { scope: Scope }) =>
            this.scopeCreated(scope),
        );
        eventBus.on("tokenSimulation.simulator.destroyScope", () =>
            this.update(() => this.updateRunning()),
        );
        eventBus.on(
            "tokenSimulation.simulator.trace",
            (trace: Partial<Trace> & { readonly scope?: Scope }) =>
                this.update(() => {
                    this.updateRunning();
                    if (trace.element && trace.action) {
                        this.trail.record(
                            {
                                action: trace.action,
                                element: trace.element,
                                parentScope: trace.parentScope,
                            },
                            SimulationRun.colorOf(trace.scope),
                        );
                    }
                }),
        );
    }

    get state(): SimulationRunState {
        return {
            active: this.active,
            running: this.running,
            paused: this.paused,
            canReset: this.instances.length > 0,
            speed: this.speed,
            steps: this.trail.steps,
        };
    }

    onChange(listener: (state: SimulationRunState) => void): void {
        this.listeners.push(listener);
    }

    /** Without a run, starts one at the start event; with one, pauses or resumes it. */
    playPause(): void {
        if (this.running) {
            this.service<{ toggle(): void }>("pauseSimulation")?.toggle();
        } else {
            this.start();
        }
    }

    reset(): void {
        this.service<{ resetSimulation(): void }>("resetSimulation")?.resetSimulation();
    }

    /** ½× → 1× → 2× → ½×. */
    cycleSpeed(): void {
        const index = SPEEDS.indexOf(this.speed as (typeof SPEEDS)[number]);
        const next = SPEEDS[(index + 1) % SPEEDS.length];
        this.service<{ setAnimationSpeed(speed: number): void }>("animation")?.setAnimationSpeed(
            next,
        );
    }

    /** As the plugin does around an import: its tokens and pads hang on elements that may be gone. */
    private restart(): void {
        const toggleMode = this.service<{ toggleMode(active: boolean): void }>("toggleMode");
        toggleMode?.toggleMode(false);
        toggleMode?.toggleMode(true);
    }

    /** Runs the start event's own ▶ pad, so the plugin starts exactly as if it was clicked. */
    private start(): void {
        if (!this.active) {
            this.service<{ toggleMode(active: boolean): void }>("toggleMode")?.toggleMode(true);
        }
        const contextPads = this.service<ContextPads>("contextPads");
        const scopeFilter = this.service<{ isShown(scope: unknown): boolean }>("scopeFilter");
        for (const startEvent of this.startCandidates()) {
            for (const handler of contextPads?.getHandlers(startEvent) ?? []) {
                for (const pad of [handler.createContextPads(startEvent) ?? []].flat()) {
                    const contexts = pad
                        .contexts?.()
                        .filter((context) => scopeFilter?.isShown(context.scope) ?? true);
                    if (pad.action && contexts?.length) {
                        pad.action(contexts);
                        return;
                    }
                }
            }
        }
    }

    // Where a run can start, in the order ▶ tries them: the process's plain start events left to
    // right, then a message or timer start; without a start event, the plugin starts at every
    // activity without an incoming flow.
    private startCandidates(): StartEvent[] {
        const registry = this.service<{
            filter(test: (element: StartEvent) => boolean): StartEvent[];
        }>("elementRegistry");
        const atProcessLevel = (element: StartEvent) =>
            PROCESS_LEVEL.test(element.parent?.type ?? "");
        const isPlain = (element: StartEvent) => !element.businessObject?.eventDefinitions?.length;
        const byPosition = (first: StartEvent, second: StartEvent) =>
            (first.x ?? 0) - (second.x ?? 0);
        const startEvents = (
            registry?.filter(
                (element) => element.type === "bpmn:StartEvent" && atProcessLevel(element),
            ) ?? []
        ).sort(
            (first, second) =>
                Number(isPlain(second)) - Number(isPlain(first)) || byPosition(first, second),
        );
        if (startEvents.length) {
            return startEvents;
        }
        return (
            registry?.filter(
                (element) =>
                    atProcessLevel(element) &&
                    IMPLICIT_START.test(element.type) &&
                    !element.incoming?.some((flow) => flow.type === "bpmn:SequenceFlow"),
            ) ?? []
        ).sort(byPosition);
    }

    // A scope without a parent is a process instance; a message flow's scope is none.
    private scopeCreated(scope: Scope): void {
        if (scope.parent || scope.element?.type === "bpmn:MessageFlow") {
            return;
        }
        this.update(() => {
            this.instances.push(scope);
            this.running = true;
        });
    }

    private updateRunning(): void {
        if (this.instances.length) {
            this.running = this.instances.some((instance) => instance.running);
        }
    }

    private clearRun(): void {
        this.update(() => {
            this.instances = [];
            this.running = false;
            this.paused = false;
            this.trail.clear();
        });
    }

    private update(change: () => void): void {
        change();
        const state = this.state;
        this.listeners.forEach((listener) => listener(state));
    }

    private service<T>(name: string): T | null {
        return this.injector.get<T>(name, false);
    }

    // The colour the plugin gave the instance; a child scope may carry it or leave it to its parent.
    private static colorOf(scope: Scope | undefined): string | null {
        for (let current = scope; current; current = current.parent ?? undefined) {
            if (current.colors?.primary) {
                return current.colors.primary;
            }
        }
        return null;
    }
}
