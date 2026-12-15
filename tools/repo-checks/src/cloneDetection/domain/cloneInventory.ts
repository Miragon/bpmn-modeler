import { isValueSetSource } from "../../repeatedValueSets/domain/repeatedValueSets";
import type { StatementListSource } from "./equalStatementRuns";
import type { TypeAliasSource } from "./equalTypeAliases";
import type { PinFacts } from "./pinnedFiles";
import type { MemberListSource } from "./restatedMembers";

export interface CloneSource extends StatementListSource, TypeAliasSource, MemberListSource {}

export interface CloneInventory extends PinFacts {
    readonly sources: readonly CloneSource[];
    /** POSIX paths relative to the repo root. */
    readonly workspaceDirs: readonly string[];
}

/** The script files repeated-value-sets reads, without those the repository declares generated. */
export function cloneSourcePaths(
    files: readonly string[],
    generatedFiles: readonly string[],
): string[] {
    const generated = new Set(generatedFiles);
    return files.filter((path) => isValueSetSource(path) && !generated.has(path));
}
