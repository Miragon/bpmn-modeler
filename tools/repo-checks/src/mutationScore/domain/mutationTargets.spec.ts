import { matchesGlob } from "node:path";
import { describe, expect, it } from "vitest";

import { GlobList } from "./globList";
import { changedMutationTargets, mutationTargets } from "./mutationTargets";

function globs(...patterns: string[]): GlobList {
    return new GlobList(patterns, (glob, path) => matchesGlob(path, glob));
}

const MUTATED = globs("src/**/domain/**/*.ts", "!src/**/*.{spec,test}.ts");
const SHARED_FILES = globs(
    ".github/vitest-targets.json",
    ".github/actions/setup-workspaces/**",
    "vitest.shared.ts",
    "package.json",
    "stryker.config.mjs",
    ".github/workflows/mutation.yml",
    "yarn.lock",
);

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
const EXTRAS = {
    dir: "libs/modeler-core-extras",
    slug: "libs-modeler-core-extras",
};

describe("the mutation targets", () => {
    it("are the workspaces holding a file the mutate globs match, relative to the workspace", () => {
        expect(mutationTargets(WORKSPACES, TRACKED, MUTATED)).toEqual([WEBVIEW, CORE]);
    });

    it("gain a workspace once a domain folder appears in it", () => {
        expect(
            mutationTargets(
                WORKSPACES,
                [...TRACKED, "libs/shared/src/protocol/domain/flush.ts"],
                MUTATED,
            ),
        ).toEqual([WEBVIEW, CORE, { dir: "libs/shared", slug: "libs-shared" }]);
    });

    it("follow the mutate globs, so a wider glob gains the workspaces it reaches", () => {
        expect(
            mutationTargets(
                WORKSPACES,
                TRACKED,
                globs("src/**/domain/**/*.{ts,tsx}", "!src/**/*.{spec,test}.{ts,tsx}"),
            ),
        ).toEqual([WEBVIEW, CORE, EXTRAS]);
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
            case: "the Stryker config, which every run reads, selects all",
            changed: ["stryker.config.mjs"],
            selected: [WEBVIEW, CORE],
        },
        {
            case: "a root file every Vitest target reads selects all",
            changed: ["vitest.shared.ts"],
            selected: [WEBVIEW, CORE],
        },
        {
            case: "a file in no workspace that no run reads selects none",
            changed: [
                "AGENTS.md",
                ".agents/skills/tdd/SKILL.md",
                ".github/workflows/build-docs.yml",
            ],
            selected: [],
        },
        {
            case: "a domain file beside a file no run reads selects only its workspace",
            changed: ["apps/bpmn-webview/src/domain/cardRules.ts", "AGENTS.md"],
            selected: [WEBVIEW],
        },
        { case: "no change selects none", changed: [], selected: [] },
    ])("$case", ({ changed, selected }) => {
        expect(
            changedMutationTargets(
                mutationTargets(WORKSPACES, TRACKED, MUTATED),
                WORKSPACES,
                changed,
                SHARED_FILES,
            ),
        ).toEqual(selected);
    });
});
