import { type ImportOutcome, restoresInputAfter } from "../domain/importOutcome";
import {
    type LiveEditValue,
    localEditAcrossImport,
    type LocalEditStep,
    moveDeltaOf,
} from "../domain/localEditStep";
import type { LocalInputLoss } from "../domain/localInputLoss";
import type { CapturedInput, ImportCarryParticipant } from "./importCarry";
import type { LocalEditRecorder } from "./localEditRecorder";
import { anchorOf, currentValueOf, type EditedElement, positionOf } from "./localEditValues";
import type { SurfaceReporter } from "./reporting";
import type { LiveServices } from "./surfaceCore";

interface ElementRegistry {
    get(id: string): EditedElement | undefined;
}

interface Modeling {
    updateLabel(element: EditedElement, text: string | undefined): void;
    updateProperties(element: EditedElement, properties: Record<string, unknown>): void;
    moveElements(shapes: EditedElement[], delta: { x: number; y: number }): void;
    resizeShape(shape: EditedElement, bounds: object): void;
    updateWaypoints(connection: EditedElement, waypoints: object[]): void;
}

const NOTHING: CapturedInput = {};

/** Fired after each replay, for measurements: what became of every step. */
export const LOCAL_EDIT_REPLAYED_EVENT = "localEdit.replayed";

/**
 * Spike #3037, measurements only: fired at each capture; a listener that
 * returns `false` discards the window, so that import replays nothing.
 */
export const LOCAL_EDIT_REPLAY_SWITCH_EVENT = "localEdit.replay";

export type ReplayOutcome = "applied" | "alreadyThere" | "dropped" | "threw";

export interface LocalEditReplayed {
    readonly notReplayable?: string;
    readonly steps: readonly {
        readonly kind: LocalEditStep["kind"];
        readonly elementId: string;
        readonly after: unknown;
        readonly outcome: ReplayOutcome;
    }[];
}

interface ReplayEventBus {
    fire(event: string, payload?: LocalEditReplayed): unknown;
}

/**
 * Applies the user's committed edits again after a re-import of an outside
 * change, each step on its own value, through modeling: the commands land on the
 * fresh stack and go out as the next sync. Runs first among the carries, so a
 * reopened label editor or a restored field acts on a diagram with these edits.
 */
export class LocalEditReplay implements ImportCarryParticipant {
    // A lock ends held input; these edits are in the diagram already, not held.
    readonly keptWhileLocked = true;

    constructor(
        private readonly recorder: LocalEditRecorder,
        private readonly services: LiveServices,
        private readonly reporter: Pick<SurfaceReporter, "reportError">,
    ) {}

    capture(): CapturedInput {
        const window = this.recorder.take();
        const eventBus = this.services.liveService<ReplayEventBus>("eventBus");
        if (eventBus?.fire(LOCAL_EDIT_REPLAY_SWITCH_EVENT) === false) {
            return NOTHING;
        }
        if (window.kind === "notReplayable") {
            const command = window.command;
            return {
                resume: () => {
                    this.announce({ notReplayable: command, steps: [] });
                    return [];
                },
            };
        }
        if (window.edits.length === 0) {
            return NOTHING;
        }
        return { resume: (outcome) => this.resume(window.edits, outcome) };
    }

    private resume(
        edits: readonly (readonly LocalEditStep[])[],
        outcome: ImportOutcome,
    ): readonly LocalInputLoss[] {
        const losses: LocalInputLoss[] = [];
        const outcomes: LocalEditReplayed["steps"][number][] = [];
        for (const steps of edits) {
            const applied: LocalEditStep[] = [];
            const decided: [LocalEditStep, ReplayOutcome][] = [];
            for (const step of steps) {
                const live = restoresInputAfter(outcome)
                    ? this.liveValueOf(step)
                    : ({ kind: "failed" } as const);
                const decision = localEditAcrossImport(step, live);
                if (decision.kind === "apply") applied.push(step);
                if (decision.kind === "drop") losses.push(decision.loss);
                decided.push([
                    step,
                    decision.kind === "apply"
                        ? "applied"
                        : decision.kind === "drop"
                          ? "dropped"
                          : "alreadyThere",
                ]);
            }
            let threw = false;
            if (applied.length > 0) {
                // A command that throws is reported by the command stack's recovery.
                try {
                    this.apply(applied);
                } catch (error) {
                    threw = true;
                    this.reporter.reportError(error);
                }
            }
            for (const [step, stepOutcome] of decided) {
                outcomes.push({
                    kind: step.kind,
                    elementId: step.elementId,
                    after: step.after,
                    outcome: threw && stepOutcome === "applied" ? "threw" : stepOutcome,
                });
            }
        }
        this.announce({ steps: outcomes });
        return losses;
    }

    private announce(replayed: LocalEditReplayed): void {
        this.services
            .liveService<ReplayEventBus>("eventBus")
            ?.fire(LOCAL_EDIT_REPLAYED_EVENT, replayed);
    }

    private registry(): ElementRegistry | undefined {
        return this.services.liveService<ElementRegistry>("elementRegistry");
    }

    private liveValueOf(step: LocalEditStep): LiveEditValue {
        const element = this.registry()?.get(step.elementId);
        if (!element) {
            return { kind: "gone" };
        }
        const anchor = anchorOf(element);
        return {
            kind: "found",
            value: currentValueOf(step, element),
            ...(anchor ? { anchor: positionOf(anchor) } : {}),
        };
    }

    // All steps of one edit share its command, so they apply as that one command again.
    private apply(steps: readonly LocalEditStep[]): void {
        const modeling = this.services.liveService<Modeling>("modeling");
        const registry = this.registry();
        if (!modeling || !registry) {
            return;
        }
        const elementOf = (step: LocalEditStep): EditedElement => registry.get(step.elementId)!;
        const first = steps[0];
        switch (first.kind) {
            case "label":
                for (const step of steps)
                    modeling.updateLabel(elementOf(step), step.after as string | undefined);
                return;
            case "property":
                for (const [elementId, properties] of propertiesByElement(steps)) {
                    modeling.updateProperties(registry.get(elementId)!, properties);
                }
                return;
            case "move":
                modeling.moveElements(steps.map(elementOf), moveDeltaOf(first));
                return;
            case "resize":
                modeling.resizeShape(elementOf(first), { ...first.after });
                return;
            case "waypoints":
                modeling.updateWaypoints(
                    elementOf(first),
                    first.after.map((point) => ({ ...point })),
                );
                return;
        }
    }
}

function propertiesByElement(
    steps: readonly LocalEditStep[],
): Map<string, Record<string, unknown>> {
    const byElement = new Map<string, Record<string, unknown>>();
    for (const step of steps) {
        if (step.kind !== "property") continue;
        byElement.set(step.elementId, { ...byElement.get(step.elementId), [step.key]: step.after });
    }
    return byElement;
}
