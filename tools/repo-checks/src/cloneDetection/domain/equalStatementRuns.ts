import type { StatementList } from "@miragon/architecture-testing/domain";

import { type CloneOccurrence, groupedBy, inReportOrder } from "./cloneOccurrence";
import { bodyGroupLookup, type FunctionBodySource } from "./equalFunctionBodies";

export interface StatementListSource extends FunctionBodySource {
    readonly statementLists: readonly StatementList[];
}

export interface RunGroup {
    readonly occurrences: readonly CloneOccurrence[];
    /** The statements of the run, counted at the top of its block. */
    readonly statements: number;
}

/** Statements `start` to `start + length - 1` of one list. */
interface Run {
    readonly source: StatementListSource;
    readonly list: StatementList;
    readonly start: number;
}

export const RUN_STATEMENTS = 3;
/** Three one-line statements, such as three guards or three calls, repeat by coincidence. */
export const MIN_HELD_STATEMENTS = RUN_STATEMENTS + 2;
const MIN_FUNCTIONS = 2;

function shapeAt({ list, start }: Run, offset: number): string | undefined {
    return list.statements[start + offset]?.shape;
}

function allHaveOneShape(runs: readonly Run[], offset: number): boolean {
    const shape = shapeAt(runs[0], offset);
    return shape !== undefined && runs.every((run) => shapeAt(run, offset) === shape);
}

function outermostFunction({ source, list }: Run): string {
    return `${source.path}\n${list.enclosing[0]}`;
}

function runsByFirstStatements(sources: readonly StatementListSource[]): Run[][] {
    const starts = sources.flatMap((source) =>
        source.statementLists.flatMap((list) =>
            list.statements
                .slice(0, Math.max(list.statements.length - RUN_STATEMENTS + 1, 0))
                .map((_, start): Run => ({ source, list, start })),
        ),
    );
    // A shape is long; its number keeps the keys of the windows short.
    const shapeNumbers = new Map<string, number>();
    const numberOf = (shape: string): number => {
        const known = shapeNumbers.get(shape) ?? shapeNumbers.size;
        shapeNumbers.set(shape, known);
        return known;
    };
    const firstStatements = (run: Run): string =>
        Array.from({ length: RUN_STATEMENTS }, (_, offset) =>
            numberOf(shapeAt(run, offset) as string),
        ).join(" ");
    return [...groupedBy(starts, firstStatements).values()];
}

/**
 * Groups of runs of consecutive statements of one block that two or more functions hold alike,
 * each as long as all of them agree. A run a longer one of the same functions holds is left out,
 * and so is one inside functions that `equalBodyGroups` already groups.
 */
export function equalRunGroups(sources: readonly StatementListSource[]): RunGroup[] {
    const bodyGroupOf = bodyGroupLookup(sources);
    const bodyGroupsAround = ({ source: { path }, list }: Run): number[] =>
        list.enclosing.flatMap((index) => bodyGroupOf(path, index) ?? []);
    const insideOneBodyGroup = (runs: readonly Run[]): boolean =>
        bodyGroupsAround(runs[0]).some((group) =>
            runs.every((run) => bodyGroupsAround(run).includes(group)),
        );
    const sharedLength = (runs: readonly Run[]): number => {
        let length = RUN_STATEMENTS;
        while (allHaveOneShape(runs, length)) {
            length += 1;
        }
        return length;
    };
    const heldStatements = ({ list, start }: Run, length: number): number =>
        list.statements
            .slice(start, start + length)
            .reduce((held, { statements }) => held + statements, 0);
    return inReportOrder(
        runsByFirstStatements(sources)
            .filter(
                (runs) =>
                    new Set(runs.map(outermostFunction)).size >= MIN_FUNCTIONS &&
                    // The statement before belongs to the run when all share it: the run that starts there reports it.
                    !allHaveOneShape(runs, -1) &&
                    !insideOneBodyGroup(runs),
            )
            .map((runs) => ({ runs, statements: sharedLength(runs) }))
            .filter(
                ({ runs, statements }) =>
                    heldStatements(runs[0], statements) >= MIN_HELD_STATEMENTS,
            )
            .map(({ runs, statements }) => ({
                statements,
                occurrences: runs.map(({ source, list, start }) => ({
                    path: source.path,
                    line: list.statements[start].line,
                    name: source.functionBodies[list.enclosing[list.enclosing.length - 1]].name,
                })),
            })),
    );
}
