import type { TypeAliasBody } from "@miragon/architecture-testing/domain";

import { type CloneOccurrence, groupedBy, inReportOrder } from "./cloneOccurrence";
import { spansFiles } from "./sourcePlaces";

export interface TypeAliasSource {
    readonly path: string;
    readonly typeAliases: readonly TypeAliasBody[];
}

export interface AliasGroup {
    readonly occurrences: readonly CloneOccurrence[];
}

export const MIN_ALIAS_NODES = 8;

// A union of string literals is a value set, which repeated-value-sets reports in any order.
function isMeasured({ nodes, stringLiteralsOnly }: TypeAliasBody): boolean {
    return nodes >= MIN_ALIAS_NODES && !stringLiteralsOnly;
}

/** Groups of type aliases in two or more files whose types have one shape. */
export function equalAliasGroups(sources: readonly TypeAliasSource[]): AliasGroup[] {
    const aliases = sources.flatMap(({ path, typeAliases }) =>
        typeAliases
            .filter(isMeasured)
            .map(({ shape, line, name }) => ({ shape, path, line, name })),
    );
    return inReportOrder(
        [...groupedBy(aliases, ({ shape }) => shape).values()]
            .filter((group) => spansFiles(group.map(({ path }) => path)))
            .map((group) => ({
                occurrences: group.map(({ path, line, name }) => ({ path, line, name })),
            })),
    );
}
