import { workspaceDirOf } from "../../changeCoupling/domain/sourceLayout";

// A file outside every workspace counts by its top-level folder, such as the scripts of .github.
function placeOf(path: string, workspaceDirs: readonly string[]): string {
    return workspaceDirOf(path, workspaceDirs) ?? path.slice(0, Math.max(path.indexOf("/"), 0));
}

export function spansWorkspaces(
    paths: readonly string[],
    workspaceDirs: readonly string[],
): boolean {
    return new Set(paths.map((path) => placeOf(path, workspaceDirs))).size > 1;
}

export function spansFiles(paths: readonly string[]): boolean {
    return new Set(paths).size > 1;
}
