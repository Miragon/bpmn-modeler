import { describe, expect, it } from "vitest";

import { formatWarning, inputFlushWarning } from "./operationErrors";

describe("inputFlushWarning", () => {
    it("keeps the message and stack of an Error", () => {
        const error = new Error("apply failed");

        const warning = inputFlushWarning(error);

        expect(warning).toEqual({
            message: "Unable to apply input waiting in the DMN view",
            error,
        });
        expect(formatWarning(warning)).toContain("apply failed");
    });

    it("turns a thrown non-Error into its text", () => {
        expect(inputFlushWarning("apply failed")).toEqual({
            message: "Unable to apply input waiting in the DMN view",
            error: { message: "apply failed" },
        });
    });
});
