import { BpmnModdle } from "bpmn-moddle";
import { describe, expect, it } from "vitest";

import { miragonLintRules } from "./miragonLintRules";

function extendsOf(scope: Parameters<typeof miragonLintRules.defaultConfig>[0]): string[] {
    return [miragonLintRules.defaultConfig(scope).extends ?? []].flat();
}

describe("miragonLintRules", () => {
    it.each([
        { scope: {}, camunda: false },
        { scope: { engine: "c7" as const }, camunda: true },
        { scope: { engine: "c8" as const, engineVersion: "8.7.0" }, camunda: true },
    ])("adds the engine layer for $scope only with an engine: $camunda", ({ scope, camunda }) => {
        expect(extendsOf(scope).some((entry) => entry.includes("camunda-compat"))).toBe(camunda);
    });

    it("binds the engine layer to the version the diagram targets", () => {
        expect(extendsOf({ engine: "c8", engineVersion: "8.7.0" })).toContain(
            "plugin:camunda-compat/camunda-cloud-8-7",
        );
    });

    it("always lints with Miragon's modeling layer", () => {
        expect(extendsOf({}).some((entry) => entry.includes("@miragon/rules"))).toBe(true);
    });

    it("builds a linter that runs the given config", async () => {
        const event = await miragonLintRules
            .linterFor({ rules: { "no-such-rule": "error" } })
            .run(BpmnModdle().create("bpmn:Definitions"));

        expect(event.unresolved).toEqual(["bpmnlint/no-such-rule"]);
    });
});
