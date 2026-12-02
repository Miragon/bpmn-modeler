import { describe, expect, it } from "vitest";

import { changedMutationTargets, mutationTargets } from "./mutationTargets";

const WORKSPACES = [
    { dir: "libs/modeler-core" },
    { dir: "apps/bpmn-webview" },
    { dir: "libs/shared" },
    { dir: "libs/specs-only" },
    { dir: "libs/modeler-core-extras" },
];

const TRACKED = [
    "libs/modeler-core/src/modeler/bpmn/domain/lint.ts",
    "libs/modeler-core/src/modeler/bpmn/domain/lint.spec.ts",
    "apps/bpmn-webview/src/domain/cardRules.ts",
    "libs/shared/src/protocol/messages.ts",
    "libs/shared/test/domain/fixture.ts",
    "libs/specs-only/src/kernel/domain/rule.spec.ts",
    "libs/specs-only/src/kernel/domain/rule.test.ts",
    "libs/modeler-core-extras/src/domain/view.tsx",
];

const CORE = {
    dir: "libs/modeler-core",
    slug: "libs-modeler-core",
};
const WEBVIEW = {
    dir: "apps/bpmn-webview",
    slug: "apps-bpmn-webview",
};

describe("the mutation targets", () => {
    it("are the workspaces whose src/ holds a domain folder with a TypeScript file other than a spec", () => {
        expect(mutationTargets(WORKSPACES, TRACKED)).toEqual([WEBVIEW, CORE]);
    });

    it("gain a workspace once a domain folder appears in it", () => {
        expect(
            mutationTargets(WORKSPACES, [...TRACKED, "libs/shared/src/protocol/domain/flush.ts"]),
        ).toEqual([WEBVIEW, CORE, { dir: "libs/shared", slug: "libs-shared" }]);
    });
});

describe("the mutation targets a change selects", () => {
    it.each([
        {
            case: "a file in a target's workspace selects that target",
            changed: [
                "apps/bpmn-webview/src/domain/cardRules.ts",
                "apps/bpmn-webview/vitest.config.ts",
            ],
            selected: [WEBVIEW],
        },
        {
            case: "a workspace whose dir starts with a target's dir is not that target",
            changed: ["libs/modeler-core-extras/src/domain/view.tsx"],
            selected: [],
        },
        {
            case: "a file in a workspace without domain folders selects none",
            changed: ["libs/shared/src/protocol/messages.ts"],
            selected: [],
        },
        {
            case: "a file outside every workspace selects all",
            changed: ["stryker.config.mjs"],
            selected: [WEBVIEW, CORE],
        },
        { case: "no change selects none", changed: [], selected: [] },
    ])("$case", ({ changed, selected }) => {
        expect(
            changedMutationTargets(mutationTargets(WORKSPACES, TRACKED), WORKSPACES, changed),
        ).toEqual(selected);
    });
});
