import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { TempGitRepository } from "../../../fitness/__fixtures__/tempGitRepository";
import { cloneFindings } from "../../domain/cloneFindings";
import { EngineCloneSources } from "./engineCloneSources";

const RULE = [
    "export interface Target {",
    "    id: string;",
    "    name: string;",
    "    engine: string;",
    "}",
    "export type Reply = { ok: true; value: Target } | { ok: false; reason: string };",
    "export function decide(target: Target, known: string[]): Reply {",
    "    if (!known.includes(target.engine)) {",
    '        return { ok: false, reason: "unknown engine" };',
    "    }",
    "    const name = target.name.trim();",
    "    return { ok: true, value: { ...target, name } };",
    "}",
].join("\n");

function contractSpec(subject: string): string {
    return [
        'import { describeContract } from "@scope/kit";',
        `import { decide } from "${subject}";`,
        "describeContract(decide);",
    ].join("\n");
}

let repository: TempGitRepository;

beforeEach(() => {
    repository = new TempGitRepository();
    const files: Record<string, string> = {
        "package.json": JSON.stringify({ workspaces: ["libs/*", "tools/kit"] }),
        "tsconfig.base.json": JSON.stringify({
            compilerOptions: { paths: { "@scope/kit": ["./tools/kit/contract.ts"] } },
        }),
        ".gitattributes": "libs/home/src/generated.ts linguist-generated\n",
        "libs/home/src/rule.ts": RULE,
        "libs/home/src/rule.spec.ts": contractSpec("./rule"),
        "libs/home/src/generated.ts": RULE,
        "libs/home/src/types.d.ts": RULE,
        "libs/home/src/__fixtures__/rule.ts": RULE,
        "libs/home/vite.config.ts": RULE,
        "libs/home/src/deleted.ts": RULE,
        "libs/copy/src/rule.ts": RULE,
        "libs/copy/src/rule.spec.ts": contractSpec("./rule"),
        "libs/copy/src/pin.spec.ts": [
            'import type { Target } from "../../home/src/rule";',
            'import type { Target as Copy } from "./rule";',
            "expectTypeOf<Copy>().toEqualTypeOf<Target>();",
        ].join("\n"),
        "tools/kit/contract.ts": "export function describeContract(subject) {\n    subject();\n}",
    };
    for (const [path, content] of Object.entries(files)) {
        repository.write(path, content);
    }
    repository.git("add", "--all");
    repository.git("commit", "--quiet", "-m", "fixture");
    repository.write("libs/home/src/untracked.ts", RULE);
    rmSync(join(repository.root, "libs/home/src/deleted.ts"));
});

afterEach(() => {
    repository.remove();
});

describe("the engine clone sources", () => {
    it("read the functions, statements, aliases and member lists of the tracked production scripts", () => {
        const { sources } = new EngineCloneSources().read(repository.root);

        expect(
            sources.map(({ path, functionBodies, statementLists, typeAliases, memberLists }) => ({
                path,
                functions: functionBodies.map(({ name, line }) => `${name}:${line}`),
                statements: statementLists.map(({ statements }) =>
                    statements.map(({ line }) => line),
                ),
                aliases: typeAliases.map(({ name, line }) => `${name}:${line}`),
                members: memberLists.map(({ name, members }) => `${name}:${members.length}`),
            })),
        ).toEqual([
            {
                path: "libs/copy/src/rule.ts",
                functions: ["decide:7"],
                statements: [[8, 11, 12], [9]],
                aliases: ["Reply:6"],
                members: ["Target:3", "undefined:2", "undefined:2"],
            },
            {
                path: "libs/home/src/rule.ts",
                functions: ["decide:7"],
                statements: [[8, 11, 12], [9]],
                aliases: ["Reply:6"],
                members: ["Target:3", "undefined:2", "undefined:2"],
            },
            {
                path: "tools/kit/contract.ts",
                functions: ["describeContract:1"],
                statements: [[2]],
                aliases: [],
                members: [],
            },
        ]);
    });

    it("read the workspaces, the type equality pins and the helpers specs call", () => {
        const { workspaceDirs, typePins, specHelperCalls } = new EngineCloneSources().read(
            repository.root,
        );

        expect({ workspaceDirs, typePins, specHelperCalls }).toEqual({
            workspaceDirs: ["libs/copy", "libs/home", "tools/kit"],
            typePins: [{ path: "libs/copy/src/rule.ts", pinnedPath: "libs/home/src/rule.ts" }],
            specHelperCalls: [
                {
                    path: "libs/copy/src/rule.spec.ts",
                    importedFiles: ["libs/copy/src/rule.ts", "tools/kit/contract.ts"],
                    helpers: [{ file: "tools/kit/contract.ts", name: "describeContract" }],
                },
                {
                    path: "libs/home/src/rule.spec.ts",
                    importedFiles: ["libs/home/src/rule.ts", "tools/kit/contract.ts"],
                    helpers: [{ file: "tools/kit/contract.ts", name: "describeContract" }],
                },
            ],
        });
    });

    it("give a copied file's function, alias and members one shape each, which the pins explain", () => {
        const findings = cloneFindings(new EngineCloneSources().read(repository.root));

        expect(findings.map(({ key, group }) => ({ key, group }))).toEqual([
            {
                key: "members: libs/copy/src/rule.ts Target ≈ libs/home/src/rule.ts Target",
                group: "explained",
            },
            {
                key: "type alias: libs/copy/src/rule.ts Reply ≈ libs/home/src/rule.ts Reply",
                group: "explained",
            },
            {
                key: "function body: libs/copy/src/rule.ts decide ≈ libs/home/src/rule.ts decide",
                group: "explained",
            },
        ]);
    });
});
