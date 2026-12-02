import type { ImportGraph } from "./importGraph";
import type { Violation } from "./knownExceptions";
import { roleOf } from "./roleFolders";
import type { Role } from "./roleFolders";

export interface FolderTable {
    /** What each folder may import besides itself; a path the map does not name is no folder of the table. */
    readonly reads: ReadonlyMap<string, readonly string[]>;
    readonly roles: readonly Role[];
    /** Names the folders in a misplaced file's violation, as in `(no stage)`. */
    readonly folderNoun: string;
}

export interface FolderTableRules {
    readonly misplacedFiles: (graph: ImportGraph) => Violation[];
    readonly unlistedReads: (graph: ImportGraph) => Violation[];
}

/**
 * The rules of a workspace whose role folders sit in folders a read table lists. A file in no
 * role folder is left to the role-folder rule of the workspace's kind.
 */
export function folderTableRules({ reads, roles, folderNoun }: FolderTable): FolderTableRules {
    function isMisplaced(path: string): boolean {
        const location = roleOf(path);
        return (
            location !== undefined &&
            !(reads.has(location.context) && roles.includes(location.role))
        );
    }

    function isUnlistedRead(from: string, to: string): boolean {
        const fromFolder = roleOf(from)?.context ?? "";
        const toFolder = roleOf(to)?.context ?? "";
        const allowed = reads.get(fromFolder);
        return (
            allowed !== undefined &&
            reads.has(toFolder) &&
            toFolder !== fromFolder &&
            !allowed.includes(toFolder)
        );
    }

    return {
        misplacedFiles: ({ files }) =>
            files.filter(isMisplaced).map((path) => ({ from: path, to: `(no ${folderNoun})` })),
        unlistedReads: ({ edges }) =>
            edges.flatMap(({ from, to }) =>
                to !== undefined && isUnlistedRead(from, to) ? [{ from, to }] : [],
            ),
    };
}
