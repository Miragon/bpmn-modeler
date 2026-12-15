import { PageVisibility, takesCommands } from "../../kernel/domain/pageVisibility";

/** Whether a command that reads or changes a page acts on the command target, or is refused. */
export type CommandReach = { kind: "act"; editorId: string } | { kind: "refuse" };

export function commandReach(
    targetId: string | undefined,
    page: PageVisibility | undefined,
): CommandReach {
    if (targetId === undefined || !takesCommands(page)) return { kind: "refuse" };
    return { kind: "act", editorId: targetId };
}
