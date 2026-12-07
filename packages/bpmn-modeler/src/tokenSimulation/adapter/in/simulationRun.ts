import { SimulationTrail, type TracedElement, type TrailStep } from "../../domain/simulationTrail";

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

    private speed: number;

    constructor(
        eventBus: EventBus,
        private readonly injector: OptionalInjector,
    ) {
        this.speed =
            this.service<{ getAnimationSpeed(): number }>("animation")?.getAnimationSpeed() ?? 1;
        eventBus.on("tokenSimulation.toggleMode", ({ active }: { active: boolean }) => {
            this.active = active;
            this.clearRun();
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
            ({
                action,
                element,
                scope,
            }: {
                action: string;
                element?: TracedElement;
                scope?: Scope;
            }) =>
                this.update(() => {
                    this.updateRunning();
                    if (element) {
                        this.trail.record(action, element, SimulationRun.colorOf(scope));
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

    /** Runs the start event's own ▶ pad, so the plugin starts exactly as if it was clicked. */
    private start(): void {
        if (!this.active) {
            this.service<{ toggleMode(active: boolean): void }>("toggleMode")?.toggleMode(true);
        }
        const contextPads = this.service<ContextPads>("contextPads");
        const scopeFilter = this.service<{ isShown(scope: unknown): boolean }>("scopeFilter");
        for (const startEvent of this.startEvents()) {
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

    // The process's plain start events first, left to right; a message or timer start after them.
    private startEvents(): StartEvent[] {
        const registry = this.service<{
            filter(test: (element: StartEvent) => boolean): StartEvent[];
        }>("elementRegistry");
        const isPlain = (element: StartEvent) => !element.businessObject?.eventDefinitions?.length;
        return (
            registry?.filter(
                (element) =>
                    element.type === "bpmn:StartEvent" &&
                    PROCESS_LEVEL.test(element.parent?.type ?? ""),
            ) ?? []
        ).sort(
            (first, second) =>
                Number(isPlain(second)) - Number(isPlain(first)) ||
                (first.x ?? 0) - (second.x ?? 0),
        );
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
