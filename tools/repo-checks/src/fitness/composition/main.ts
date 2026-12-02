import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { runMissedPartnerCli } from "../../changeCoupling/adapter/in/missedPartnerCli";
import { EngineScriptSources } from "../../changeCoupling/adapter/out/engineScriptSources";
import { EngineSourceStructure } from "../../changeCoupling/adapter/out/engineSourceStructure";
import { replayMissedPartnersAtHead } from "../../changeCoupling/service/missedPartnerReplayService";
import { GitCommitHistory } from "../../history/adapter/out/gitCommitHistory";
import { runMutationCli } from "../../mutationScore/adapter/in/mutationCli";
import { GitMutationSources } from "../../mutationScore/adapter/out/gitMutationSources";
import { MutationRunDirectory } from "../../mutationScore/adapter/out/mutationRunDirectory";
import { StrykerReportFile } from "../../mutationScore/adapter/out/strykerReportFile";
import {
    mutationTargetsToRun,
    recordMutationRun,
    summarizeMutationReport,
} from "../../mutationScore/service/mutationRunService";

import { type FitnessUseCases, runFitnessCli } from "../adapter/in/cli";
import { checkoutRoot, GitRepository } from "../adapter/out/gitRepository";
import { GitSnapshotBranch } from "../adapter/out/gitSnapshotBranch";
import { GitWorktreeCheckout } from "../adapter/out/gitWorktreeCheckout";
import { SnapshotDirectory } from "../adapter/out/snapshotDirectory";
import { createFitnessReport, type FitnessReportPorts } from "../service/fitnessReportService";
import { recordSnapshots } from "../service/snapshotService";
import { FITNESS_FUNCTIONS } from "./fitnessFunctions";

// Without --repo, the checkout that holds this code is the one measured, wherever the command was started.
const REPO_ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));

// Yarn runs the script in the workspace dir, so a relative path means one from the repository root.
function callerPath(path: string): string {
    return resolve(REPO_ROOT, path);
}

const OUTPUT = {
    out: (text: string) => process.stdout.write(text),
    error: (text: string) => process.stderr.write(text),
    writeFile: (path: string, text: string) => writeFileSync(callerPath(path), text),
};

function runMutation(args: readonly string[]): number {
    const reports = new StrykerReportFile();
    return runMutationCli(
        args,
        {
            record: ({ outDir, reports: reportPaths, ...run }) =>
                recordMutationRun(reports, new MutationRunDirectory(callerPath(outDir)), {
                    ...run,
                    reports: reportPaths.map(({ workspaceDir, reportPath }) => ({
                        workspaceDir,
                        reportPath: callerPath(reportPath),
                    })),
                }),
            summary: ({ workspaceDir, reportPath }) =>
                summarizeMutationReport(reports, {
                    workspaceDir,
                    reportPath: callerPath(reportPath),
                }),
            targets: (base) => mutationTargetsToRun(new GitMutationSources(), REPO_ROOT, base),
        },
        OUTPUT,
    );
}

function runMissedPartner(args: readonly string[]): number {
    const ports = {
        history: new GitCommitHistory(),
        sources: new EngineSourceStructure(),
        scripts: new EngineScriptSources(),
    };
    return runMissedPartnerCli(
        args,
        { replay: () => replayMissedPartnersAtHead(ports, REPO_ROOT) },
        OUTPUT,
    );
}

function reportPorts(repoRoot: string): FitnessReportPorts {
    return {
        repoRoot,
        history: new GitRepository(repoRoot, new GitCommitHistory()),
        snapshots: new GitSnapshotBranch(repoRoot),
        checkout: new GitWorktreeCheckout(repoRoot),
    };
}

export function run(args: readonly string[]): number {
    if (args[0] === "mutation") {
        return runMutation(args.slice(1));
    }
    if (args[0] === "missed-partner") {
        return runMissedPartner(args.slice(1));
    }
    const useCases: FitnessUseCases = {
        report: ({ repo, ...refs }) =>
            createFitnessReport(
                FITNESS_FUNCTIONS,
                refs,
                reportPorts(repo === undefined ? REPO_ROOT : checkoutRoot(callerPath(repo))),
            ),
        recordSnapshots: (outDir) =>
            recordSnapshots(FITNESS_FUNCTIONS, {
                ...reportPorts(REPO_ROOT),
                writer: new SnapshotDirectory(callerPath(outDir)),
            }),
    };
    return runFitnessCli(args, useCases, OUTPUT);
}
