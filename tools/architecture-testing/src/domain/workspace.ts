export interface Workspace {
    readonly name: string;
    /** POSIX path relative to the repo root. */
    readonly dir: string;
    /** The manifest's `architecture` field, unchecked; see `isWorkspaceKind`. */
    readonly kind?: string;
}

/** A specifier names a workspace by its exact package name or a subpath of it. */
export function workspaceOfSpecifier(
    specifier: string,
    workspaces: readonly Workspace[],
): Workspace | undefined {
    return workspaces.find(({ name }) => specifier === name || specifier.startsWith(`${name}/`));
}
