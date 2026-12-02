export type WorkspaceKind = "hexagonal" | "diagram-js" | "flat";

const WORKSPACE_KINDS: readonly string[] = ["hexagonal", "diagram-js", "flat"];

export function isWorkspaceKind(kind: string | undefined): kind is WorkspaceKind {
    return kind !== undefined && WORKSPACE_KINDS.includes(kind);
}
