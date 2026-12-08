export type TrailStepKind = "event" | "gateway" | "activity";

/** One step of a run as the log lists it: an element a token reached, in its instance's colour. */
export interface TrailStep {
    /** The step's number in the run, counting on past the steps the trail drops. */
    readonly number: number;
    readonly name: string;
    readonly kind: TrailStepKind;
    readonly color: string | null;
}

/** The part of a diagram element the simulator's trace names. */
export interface TracedElement {
    readonly id: string;
    readonly type: string;
    readonly businessObject?: { readonly name?: unknown };
}

/** The part of a simulator trace the trail reads. */
export interface Trace {
    readonly action: string;
    readonly element: TracedElement;
    /** Set when a signal starts a token in a scope of its own, not in one already waiting. */
    readonly parentScope?: unknown;
}

// The trail lists what a token reaches, not how it gets there.
const NOT_A_STEP = /^bpmn:(SequenceFlow|MessageFlow|Process|Participant)$/;
// A long or looping run keeps its newest steps.
const TRAIL_LIMIT = 500;

/** The steps of the current run, newest last. */
export class SimulationTrail {
    private recorded: readonly TrailStep[] = [];

    private count = 0;

    get steps(): readonly TrailStep[] {
        return this.recorded;
    }

    /** Adds the trace as a step if it is one, and tells whether it was. */
    record(trace: Trace, color: string | null): boolean {
        if (!SimulationTrail.isStep(trace)) {
            return false;
        }
        const { element } = trace;
        this.count += 1;
        const step: TrailStep = {
            number: this.count,
            name: SimulationTrail.nameOf(element),
            kind: SimulationTrail.kindOf(element.type),
            color,
        };
        this.recorded = [...this.recorded.slice(1 - TRAIL_LIMIT), step];
        return true;
    }

    clear(): void {
        this.recorded = [];
        this.count = 0;
    }

    // A token enters most elements. A start or boundary event, and a catch event behind an
    // event-based gateway, are signalled in a scope of their own instead; a signal to a token that
    // already waits is no new step.
    private static isStep({ action, element, parentScope }: Trace): boolean {
        if (NOT_A_STEP.test(element.type)) {
            return false;
        }
        return action === "enter" || (action === "signal" && Boolean(parentScope));
    }

    private static nameOf(element: TracedElement): string {
        const name = element.businessObject?.name;
        return typeof name === "string" && name.trim() ? name : element.id;
    }

    private static kindOf(type: string): TrailStepKind {
        if (type.endsWith("Event")) {
            return "event";
        }
        return type.endsWith("Gateway") ? "gateway" : "activity";
    }
}
