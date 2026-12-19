import {
    defineFitnessFunction,
    type FitnessFunction,
    InsufficientHistory,
} from "../../fitness/domain/fitnessFunction";
import { mutationScoreOnChain } from "../domain/mutationScore";
import type { MutationRuns } from "../port/MutationRuns";
import { MUTATION_SCORE_EVIDENCE } from "./mutationScoreEvidence";

export interface MutationScorePorts {
    readonly runs: MutationRuns;
}

export function createMutationScoreFitnessFunction({ runs }: MutationScorePorts): FitnessFunction {
    return defineFitnessFunction({
        id: "mutation-score",
        version: 2,
        categories: { scope: "atomic", cadence: "triggered", result: "dynamic" },
        measures: `Per domain folder (src/domain or src/<context>/domain) of every workspace whose src/ holds one, and in total per workspace, the mutation score of each stored Stryker run on the measured commit's first-parent chain: detected (Killed, Timeout) ÷ (detected + undetected (Survived, NoCoverage)) × 100, Stryker's definition; other statuses do not count. The weekly and manual runs of the Mutation workflow on main mutate every such workspace, one job each, and store the tallies of every job that wrote a report together as mutation/<run id>.json on fitness-history; incremental pull-request and merge runs are not stored. Each message gives the latest score with its tallies and the last 8 runs, oldest first; a run from before a folder was mutated shows no score for it, and two runs on one commit both count. Nothing is recomputed from git: the series starts at the first stored run.`,
        reliesOn: {
            skill: "tdd",
            rule: "prove the spec bites: kill each surviving mutant with a spec or state why it is equivalent",
        },
        misses: [
            "Code outside the domain folders: services, adapters and composition are not mutated.",
            "A mutant that only another workspace's spec or a browser spec kills counts as undetected: each workspace's job runs its own Vitest config (vitest.unit.config.ts where one exists, which runs no browser spec), so a spec that reaches another workspace's domain by path or alias never runs against its mutants.",
            "Incremental pull-request and merge runs mutate only the workspaces that hold a changed file: a changed spec in another workspace that imports a workspace's source by path does not select it, and its job would not run that spec anyway.",
            "A workspace whose job failed or ran out of time has no score in that run, and a run with no report at all stores nothing: a suite of slow specs can keep a workspace from ever finishing a full run.",
        ],
        reportsWrongly: [
            "At the commit a run measured, the stored snapshot predates the run, so the next report shows that run's score as a change.",
            "Equivalent mutants count as undetected, so a domain folder can stay below 100 % with every rule covered.",
            "A domain folder moved or renamed shows as new and its old folder as resolved once a run measures it: the key names the folder, and the report follows file renames only.",
            "A workspace missing from the latest run, because its job failed, drops out of the report until a run measures it again.",
        ],
        evidence: MUTATION_SCORE_EVIDENCE,
        // Its rows come from a stored run, not from the pull request the next report measures.
        changesView: "full-report-only",
        findFindings: ({ repoRoot, commit }) => {
            const outcome = mutationScoreOnChain(
                runs.firstParentChain(repoRoot, commit),
                runs.storedRuns(repoRoot),
            );
            if (outcome.kind === "noRun") {
                throw new InsufficientHistory(outcome.reason);
            }
            return outcome.findings;
        },
    });
}
