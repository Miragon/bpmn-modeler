import { describe, expect, it } from "vitest";

import { chooserRequest } from "./chooserSession";

describe("chooserRequest", () => {
    it.each([
        { open: undefined, requested: "Task_1", kind: "open" },
        { open: "Task_1", requested: "Task_1", kind: "keep" },
        { open: "Task_1", requested: "Task_2", kind: "replace" },
    ] as const)(
        "answers $kind for $requested while the chooser is open for $open",
        ({ open, requested, kind }) => {
            expect(chooserRequest(open, requested)).toEqual({ kind });
        },
    );
});
