import type { FunctionBody } from "@miragon/architecture-testing/domain";

import { type CloneOccurrence, groupedBy, inReportOrder } from "./cloneOccurrence";

export interface FunctionBodySource {
    readonly path: string;
    /** The file's functions in source order, as their `enclosing` indices count them. */
    readonly functionBodies: readonly FunctionBody[];
}

export interface BodyGroup {
    readonly occurrences: readonly CloneOccurrence[];
    readonly nodes: number;
}

interface Unit {
    readonly path: string;
    readonly index: number;
    readonly body: FunctionBody;
}

export const MIN_BODY_NODES = 30;
const MIN_OCCURRENCES = 2;

function groupsOfOneShape(sources: readonly FunctionBodySource[]): Unit[][] {
    const unitsOf = new Map(
        sources.map(({ path, functionBodies }) => [
            path,
            functionBodies.map((body, index): Unit => ({ path, index, body })),
        ]),
    );
    const measured = [...unitsOf.values()]
        .flat()
        .filter(({ body }) => body.nodes >= MIN_BODY_NODES);
    const groups = [...groupedBy(measured, ({ body }) => body.shape).values()].filter(
        (group) => group.length >= MIN_OCCURRENCES,
    );
    const groupOf = new Map(groups.flatMap((group) => group.map((unit) => [unit, group])));
    const groupsAround = ({ path, body }: Unit): Unit[][] =>
        body.enclosing.flatMap((index) => {
            const group = groupOf.get((unitsOf.get(path) as Unit[])[index]);
            return group === undefined ? [] : [group];
        });
    // Two functions with one body hold equal inner functions too: those say nothing more.
    const repeatsLargerGroup = (group: readonly Unit[]): boolean =>
        groupsAround(group[0]).some((larger) =>
            group.every((unit) => groupsAround(unit).includes(larger)),
        );
    return groups.filter((group) => !repeatsLargerGroup(group));
}

/** Groups of functions whose bodies have one shape, without a group that only repeats a part of a larger one. */
export function equalBodyGroups(sources: readonly FunctionBodySource[]): BodyGroup[] {
    return inReportOrder(
        groupsOfOneShape(sources).map((group) => ({
            nodes: group[0].body.nodes,
            occurrences: group.map(({ path, body: { line, name } }) => ({ path, line, name })),
        })),
    );
}

/** A number per group of `equalBodyGroups`, for a function by its file and its index there. */
export function bodyGroupLookup(
    sources: readonly FunctionBodySource[],
): (path: string, index: number) => number | undefined {
    const groupOfFunction = new Map<string, number>();
    groupsOfOneShape(sources).forEach((group, groupNumber) => {
        for (const { path, index } of group) {
            groupOfFunction.set(`${path}\n${index}`, groupNumber);
        }
    });
    return (path, index) => groupOfFunction.get(`${path}\n${index}`);
}
