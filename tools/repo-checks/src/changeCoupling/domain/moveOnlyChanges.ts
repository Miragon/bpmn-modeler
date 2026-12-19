import { type CodeStatement, SCRIPT_FILE } from "@miragon/architecture-testing/domain";

import type { FileChange } from "../../history/domain/commitHistory";

/** A script's top-level code without its imports, re-exports and comments. */
export type ModuleCode = readonly CodeStatement[];

export interface ScriptToCompare {
    /** At the head. */
    readonly path: string;
    /** Unset for an added script. */
    readonly basePath?: string;
}

export interface ChangedModule {
    /** At the head. */
    readonly path: string;
    /** Unset for an added script. */
    readonly base?: ModuleCode;
    readonly head: ModuleCode;
}

/** A deleted script has no head, so it neither only moves code nor receives any. */
export function scriptsToCompare(change: readonly FileChange[]): ScriptToCompare[] {
    return change.flatMap((fileChange): ScriptToCompare[] => {
        if (fileChange.kind === "deleted" || !SCRIPT_FILE.test(fileChange.path)) {
            return [];
        }
        if (fileChange.kind === "added") {
            return [{ path: fileChange.path }];
        }
        const basePath = fileChange.kind === "renamed" ? fileChange.previousPath : fileChange.path;
        return [{ path: fileChange.path, basePath }];
    });
}

/**
 * The scripts whose code at the head equals their code at the base once each base declaration
 * that left the file and is newly declared under the same name in another changed script is set
 * aside: their change moved code but changed none.
 */
export function moveOnlyFiles(modules: readonly ChangedModule[]): Set<string> {
    const newlyDeclared = new Set(modules.flatMap(newlyDeclaredNames));
    return new Set(
        modules
            .filter(({ base, head }) => {
                if (base === undefined) {
                    return false;
                }
                const ownNames = namesOf(head);
                const reappears = (name: string): boolean =>
                    !ownNames.has(name) && newlyDeclared.has(name);
                const kept = base.filter(
                    ({ names }) => names.length === 0 || !names.every(reappears),
                );
                return sameCode(kept, head);
            })
            .map(({ path }) => path),
    );
}

function newlyDeclaredNames({ base, head }: ChangedModule): string[] {
    const baseNames = namesOf(base ?? []);
    return [...namesOf(head)].filter((name) => !baseNames.has(name));
}

function namesOf(code: ModuleCode): Set<string> {
    return new Set(code.flatMap(({ names }) => names));
}

function sameCode(left: ModuleCode, right: ModuleCode): boolean {
    return (
        left.length === right.length &&
        left.every((statement, index) => statement.code === right[index].code)
    );
}
