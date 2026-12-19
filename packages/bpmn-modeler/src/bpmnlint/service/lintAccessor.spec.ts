import { NoModelerError, type LintResults } from "@miragon/bpmn-modeler-types";
import { describe, expect, it } from "vitest";

import { LINT_SERVICE } from "../domain/lintNames";
import { type LintAccessor, lintOf } from "./lintAccessor";

const RESULTS: LintResults = { "label-required": [] };

class RecordingLintService implements LintAccessor {
    readonly pushes: unknown[][] = [];

    applyLintResults(results: LintResults | null): void {
        this.pushes.push(["applyLintResults", results]);
    }

    applyLintingDisabled(): void {
        this.pushes.push(["applyLintingDisabled"]);
    }

    startInPageLinting(config?: object, configToken?: string): void {
        this.pushes.push(["startInPageLinting", config, configToken]);
    }

    setMode(): void {
        this.pushes.push(["setMode"]);
    }
}

function surfaceWith(services: Record<string, unknown>) {
    const injector = { get: (name: string) => services[name] ?? null };
    return { getService: <T>() => injector as T };
}

describe("lintOf", () => {
    it("is undefined on a surface built without the lint module", () => {
        expect(lintOf(surfaceWith({}))).toBeUndefined();
    });

    it("forwards each host push to the lint service", () => {
        const service = new RecordingLintService();
        const lint = lintOf(surfaceWith({ [LINT_SERVICE]: service }));

        lint?.applyLintResults(RESULTS);
        lint?.applyLintingDisabled();
        lint?.startInPageLinting({ extends: "bpmnlint:recommended" }, "v2");

        expect(service.pushes).toEqual([
            ["applyLintResults", RESULTS],
            ["applyLintingDisabled"],
            ["startInPageLinting", { extends: "bpmnlint:recommended" }, "v2"],
        ]);
    });

    it("hands out only the host's three methods, not the service", () => {
        const lint = lintOf(surfaceWith({ [LINT_SERVICE]: new RecordingLintService() }));

        expect(Object.keys(lint ?? {}).sort()).toEqual([
            "applyLintResults",
            "applyLintingDisabled",
            "startInPageLinting",
        ]);
    });

    it("lets a destroyed surface's NoModelerError through", () => {
        const destroyed = {
            getService: () => {
                throw new NoModelerError();
            },
        };

        expect(() => lintOf(destroyed)).toThrow(NoModelerError);
    });
});
