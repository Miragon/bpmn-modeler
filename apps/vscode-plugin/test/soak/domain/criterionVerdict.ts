import type { RunTally, ScenarioTally } from "./runTally";
import type { Criterion } from "./scenarioCatalog";

export type CriterionStatus = "met" | "notMet" | "notMeasured";

export interface CriterionVerdict {
    readonly criterion: Criterion;
    readonly status: CriterionStatus;
    readonly lines: readonly string[];
}

export const sum = (tallies: readonly ScenarioTally[], pick: (tally: ScenarioTally) => number) =>
    tallies.reduce((total, tally) => total + pick(tally), 0);

/** A try that failed in the harness may have hidden anything, so no criterion is met past it. */
export function harnessGaps(tally: RunTally): string[] {
    const errors = sum(tally.scenarios, (scenario) => scenario.harnessErrors);
    return errors > 0 ? [`${errors} tries failed in the harness`] : [];
}

export function statusOf(failed: boolean, gaps: readonly string[]): CriterionStatus {
    return failed ? "notMet" : gaps.length > 0 ? "notMeasured" : "met";
}
