export type WorkspaceKind = "hexagonal" | "flat";

const WORKSPACE_KINDS: readonly string[] = ["hexagonal", "flat"];

export function isWorkspaceKind(kind: string | undefined): kind is WorkspaceKind {
    return kind !== undefined && WORKSPACE_KINDS.includes(kind);
}
