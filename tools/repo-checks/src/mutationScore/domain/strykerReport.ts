import { compareText } from "../../fitness/domain/finding";
import { isJsonRecord, type MutationRun } from "./mutationRun";
import type { MutationTally } from "./mutationTally";

// Stryker's mutation score: other statuses (Ignored, CompileError, RuntimeError, Pending) do not count.
const DETECTED: ReadonlySet<string> = new Set(["Killed", "Timeout"]);
const UNDETECTED: ReadonlySet<string> = new Set(["Survived", "NoCoverage"]);

// The outermost domain folder under src/, `src/domain` included.
const DOMAIN_FILE = /^(src\/(?:.+?\/)??domain)\//;

export interface ContextTally extends MutationTally {
    /** `path:line mutator` of each undetected mutant. */
    readonly survivors: readonly string[];
}

interface StrykerMutant {
    readonly status: string;
    readonly mutatorName?: string;
    readonly location?: { readonly start?: { readonly line?: number } };
}

interface OpenTally {
    detected: number;
    undetected: number;
    readonly survivors: string[];
}

function strykerMutants(path: string, file: unknown): readonly StrykerMutant[] {
    const mutants = isJsonRecord(file) ? file.mutants : undefined;
    if (!Array.isArray(mutants)) {
        throw new Error(`${path} has no mutants`);
    }
    if (!mutants.every((mutant) => isJsonRecord(mutant) && typeof mutant.status === "string")) {
        throw new Error(`${path} has a mutant without status`);
    }
    return mutants as StrykerMutant[];
}

function count(tally: OpenTally, path: string, mutant: StrykerMutant): void {
    if (DETECTED.has(mutant.status)) {
        tally.detected++;
    } else if (UNDETECTED.has(mutant.status)) {
        tally.undetected++;
        tally.survivors.push(
            `${path}:${mutant.location?.start?.line ?? 0} ${mutant.mutatorName ?? "unknown"}`,
        );
    }
}

/** Per domain folder relative to the workspace (`src/modeler/bpmn/domain`), sorted by folder. */
export function domainFolderTallies(report: unknown): ReadonlyMap<string, ContextTally> {
    if (!isJsonRecord(report) || !isJsonRecord(report.files)) {
        throw new Error("the Stryker report has no files");
    }
    const tallies = new Map<string, OpenTally>();
    for (const [path, file] of Object.entries(report.files)) {
        const folder = DOMAIN_FILE.exec(path)?.[1];
        if (folder === undefined) {
            throw new Error(`${path} is not in a domain folder under src/`);
        }
        const tally = tallies.get(folder) ?? { detected: 0, undetected: 0, survivors: [] };
        for (const mutant of strykerMutants(path, file)) {
            count(tally, path, mutant);
        }
        tallies.set(folder, tally);
    }
    return new Map([...tallies].sort(([left], [right]) => compareText(left, right)));
}

export interface WorkspaceReport {
    /** Relative to the repository root; the report names files relative to it. */
    readonly workspaceDir: string;
    readonly report: unknown;
}

/** One run over every workspace's report, keyed by domain folder from the repository root. */
export function mutationRunFromStrykerReports(
    reports: readonly WorkspaceReport[],
    commit: string,
    runId: string,
): MutationRun {
    const contexts: Record<string, MutationTally> = {};
    const seen = new Set<string>();
    for (const { workspaceDir, report } of reports) {
        if (seen.has(workspaceDir)) {
            throw new Error(`two reports of ${workspaceDir}`);
        }
        seen.add(workspaceDir);
        for (const [folder, { detected, undetected }] of domainFolderTallies(report)) {
            contexts[`${workspaceDir}/${folder}`] = { detected, undetected };
        }
    }
    return { schemaVersion: 1, runId, commit, contexts };
}
