import { describe, expect, it } from "vitest";

import { isUnreadableText, unreadableText } from "./editingLock";

describe("isUnreadableText", () => {
    it.each([
        {
            name: "a text the kernel rejected",
            error: unreadableText("unclosed tag"),
            rejected: true,
        },
        { name: "a plain error", error: new Error("unclosed tag"), rejected: false },
        {
            name: "an error with another code",
            error: Object.assign(new Error("x"), { code: "ENOENT" }),
            rejected: false,
        },
        { name: "a string", error: "unreadableText", rejected: false },
        { name: "undefined", error: undefined, rejected: false },
        {
            name: "a copy across a bundle boundary",
            error: { code: "unreadableText" },
            rejected: true,
        },
    ])("$name: $rejected", ({ error, rejected }) => {
        expect(isUnreadableText(error)).toBe(rejected);
    });

    it("keeps the cause and the message of the rejection", () => {
        const cause = new Error("parser");
        const error = unreadableText("unclosed tag", cause);

        expect(error.message).toBe("unclosed tag");
        expect(error.cause).toBe(cause);
    });
});
