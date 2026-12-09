import { describe, expect, it } from "vitest";

import { droppedPluginWarning, failedFeatureMessage } from "./featureFindings";

describe("failedFeatureMessage", () => {
    it("names a built-in known only by its position as that position", () => {
        expect(
            failedFeatureMessage({
                kind: "failed",
                feature: "feature #2",
                problem: "failed to load",
            }),
        ).toBe("feature #2 failed to load");
    });

    it("quotes a built-in's id after the word feature", () => {
        expect(
            failedFeatureMessage({
                kind: "failed",
                feature: "lint",
                problem: 'requires "linting", which no feature provides',
            }),
        ).toBe('feature "lint" requires "linting", which no feature provides');
    });
});

describe("droppedPluginWarning", () => {
    it("names a plugin known only by its position as that position", () => {
        expect(droppedPluginWarning({ feature: "plugin #1", problem: "failed to load: 404" })).toBe(
            "plugin #1 failed to load: 404; the surface is built without it",
        );
    });

    it("quotes a plugin's id after the word plugin", () => {
        expect(
            droppedPluginWarning({
                feature: "needy",
                problem: 'requires "missing", which no feature provides',
            }),
        ).toBe(
            'plugin "needy" requires "missing", which no feature provides; the surface is built without it',
        );
    });

    it("quotes an id that only looks like a position of the other list", () => {
        expect(droppedPluginWarning({ feature: "feature #1x", problem: "is broken" })).toBe(
            'plugin "feature #1x" is broken; the surface is built without it',
        );
    });
});
