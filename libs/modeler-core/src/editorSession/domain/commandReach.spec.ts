import { describe, expect, it } from "vitest";

import { PageVisibility } from "../../kernel/domain/pageVisibility";
import { CommandReach, commandReach } from "./commandReach";

describe("commandReach", () => {
    it.each<{ target: string | undefined; page: PageVisibility | undefined; reach: CommandReach }>([
        { target: undefined, page: undefined, reach: { kind: "refuse" } },
        { target: undefined, page: "shown", reach: { kind: "refuse" } },
        { target: "a", page: "shown", reach: { kind: "act", editorId: "a" } },
        { target: "a", page: undefined, reach: { kind: "act", editorId: "a" } },
        { target: "a", page: "keptHidden", reach: { kind: "refuse" } },
        { target: "a", page: "unloaded", reach: { kind: "refuse" } },
    ])(
        "answers a command on target $target with a $page page: $reach.kind",
        ({ target, page, reach }) => {
            expect(commandReach(target, page)).toEqual(reach);
        },
    );
});
