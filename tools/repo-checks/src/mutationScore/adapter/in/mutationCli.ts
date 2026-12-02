import { parseArgs } from "node:util";

import type { MutationRun } from "../../domain/mutationRun";
import type { MutationTarget } from "../../domain/mutationTargets";
import type { RecordedRun, WorkspaceReportPath } from "../../service/mutationRunService";

export interface MutationUseCases {
    record(run: RecordedRun & { readonly outDir: string }): MutationRun;
    summary(report: WorkspaceReportPath): string;
    targets(base: string | undefined): readonly MutationTarget[];
}

export interface MutationCliOutput {
    out(text: string): void;
    error(text: string): void;
}

const MUTATION_USAGE = [
    "usage: fitness mutation record --report <workspace dir>=<json> ... --commit <sha> --run <id> --out <dir>",
    "       fitness mutation summary --report <workspace dir>=<json>",
    "       fitness mutation targets [--base <sha>]",
].join("\n");

const EXIT_OK = 0;
const EXIT_BROKEN_INPUT = 1;
const EXIT_USAGE = 2;

class UsageError extends Error {}

type Values = Record<string, string | readonly string[] | undefined>;

function required(values: Values, name: string): string {
    const value = values[name];
    if (typeof value !== "string" || value.trim() === "") {
        throw new UsageError(`needs --${name}`);
    }
    return value;
}

function refuse(values: Values, command: string, names: readonly string[]): void {
    const unexpected = names.find((name) => values[name] !== undefined);
    if (unexpected !== undefined) {
        throw new UsageError(`${command} does not take --${unexpected}`);
    }
}

function workspaceReports(values: Values): WorkspaceReportPath[] {
    const reports = (values.report as readonly string[] | undefined) ?? [];
    if (reports.length === 0) {
        throw new UsageError("needs --report");
    }
    return reports.map((value) => {
        const separator = value.indexOf("=");
        if (separator <= 0 || separator === value.length - 1) {
            throw new UsageError(`--report needs <workspace dir>=<report>, not ${value}`);
        }
        return { workspaceDir: value.slice(0, separator), reportPath: value.slice(separator + 1) };
    });
}

function parseCommand(args: readonly string[]) {
    let parsed;
    try {
        parsed = parseArgs({
            args: [...args],
            options: {
                report: { type: "string", multiple: true },
                commit: { type: "string" },
                run: { type: "string" },
                out: { type: "string" },
                base: { type: "string" },
            },
            allowPositionals: true,
        });
    } catch (error) {
        throw new UsageError((error as Error).message);
    }
    const { positionals, values } = parsed;
    const [command, ...extra] = positionals;
    if (extra.length > 0) {
        throw new UsageError(`unexpected argument ${extra[0]}`);
    }
    if (command === "record") {
        refuse(values, command, ["base"]);
        return {
            command,
            reports: workspaceReports(values),
            commit: required(values, "commit"),
            runId: required(values, "run"),
            outDir: required(values, "out"),
        } as const;
    }
    if (command === "summary") {
        refuse(values, command, ["commit", "run", "out", "base"]);
        const reports = workspaceReports(values);
        if (reports.length > 1) {
            throw new UsageError("summary takes one --report");
        }
        return { command, report: reports[0] } as const;
    }
    if (command === "targets") {
        refuse(values, command, ["report", "commit", "run", "out"]);
        return {
            command,
            base: values.base === undefined ? undefined : required(values, "base"),
        } as const;
    }
    throw new UsageError(
        command === undefined ? "needs record, summary or targets" : `unknown command ${command}`,
    );
}

/** Survivors never fail: a non-zero exit means broken input. */
export function runMutationCli(
    args: readonly string[],
    useCases: MutationUseCases,
    output: MutationCliOutput,
): number {
    try {
        const command = parseCommand(args);
        if (command.command === "summary") {
            output.out(useCases.summary(command.report));
        } else if (command.command === "targets") {
            output.out(`${JSON.stringify(useCases.targets(command.base))}\n`);
        } else {
            const run = useCases.record(command);
            output.out(`Recorded run ${run.runId} at ${run.commit}\n`);
        }
        return EXIT_OK;
    } catch (error) {
        if (error instanceof UsageError) {
            output.error(`fitness mutation: ${error.message}\n${MUTATION_USAGE}\n`);
            return EXIT_USAGE;
        }
        output.error(`fitness mutation: ${(error as Error).message}\n`);
        return EXIT_BROKEN_INPUT;
    }
}
