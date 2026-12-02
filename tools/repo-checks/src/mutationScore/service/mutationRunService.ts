import type { MutationRun } from "../domain/mutationRun";
import { mutationSummaryMarkdown } from "../domain/mutationSummary";
import {
    changedMutationTargets,
    type MutationTarget,
    mutationTargets,
} from "../domain/mutationTargets";
import { domainFolderTallies, mutationRunFromStrykerReports } from "../domain/strykerReport";
import type { MutationRunWriter } from "../port/MutationRunWriter";
import type { MutationSources } from "../port/MutationSources";
import type { StrykerReports } from "../port/StrykerReports";

export interface WorkspaceReportPath {
    readonly workspaceDir: string;
    readonly reportPath: string;
}

export interface RecordedRun {
    readonly reports: readonly WorkspaceReportPath[];
    readonly commit: string;
    readonly runId: string;
}

export function recordMutationRun(
    reports: StrykerReports,
    writer: MutationRunWriter,
    { reports: reportPaths, commit, runId }: RecordedRun,
): MutationRun {
    const workspaceReports = reportPaths.map(({ workspaceDir, reportPath }) => {
        const report = reports.read(reportPath);
        if (report === undefined) {
            throw new Error(`no Stryker report at ${reportPath}`);
        }
        return { workspaceDir, report };
    });
    const run = mutationRunFromStrykerReports(workspaceReports, commit, runId);
    writer.write(run);
    return run;
}

/** A run that failed before Stryker wrote its report still gets a summary that says so. */
export function summarizeMutationReport(
    reports: StrykerReports,
    { workspaceDir, reportPath }: WorkspaceReportPath,
): string {
    const report = reports.read(reportPath);
    return report === undefined
        ? `No mutation report at \`${reportPath}\`.\n`
        : mutationSummaryMarkdown(workspaceDir, domainFolderTallies(report));
}

/** Without a base every target runs, as the weekly full run needs. */
export function mutationTargetsToRun(
    sources: MutationSources,
    repoRoot: string,
    base?: string,
): MutationTarget[] {
    const workspaces = sources.workspaces(repoRoot);
    const { mutated, sharedFiles } = sources.mutationScope(repoRoot);
    const targets = mutationTargets(workspaces, sources.trackedFiles(repoRoot), mutated);
    return base === undefined
        ? targets
        : changedMutationTargets(
              targets,
              workspaces,
              sources.changedFiles(repoRoot, base),
              sharedFiles,
          );
}
