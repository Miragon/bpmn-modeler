import { describe, expect, it } from "vitest";

import { restoresViewboxOn } from "./planeViewbox";

describe("restoresViewboxOn", () => {
    it.each([
        { captured: "Sub_1_plane", shown: "Sub_1_plane", restores: true },
        { captured: undefined, shown: undefined, restores: true },
        { captured: "Sub_1_plane", shown: "Process_1", restores: false },
        { captured: "Process_1", shown: undefined, restores: false },
        { captured: undefined, shown: "Process_1", restores: true },
    ])("is $restores for a viewbox of $captured on $shown", ({ captured, shown, restores }) => {
        expect(restoresViewboxOn(captured, shown)).toBe(restores);
    });
});
