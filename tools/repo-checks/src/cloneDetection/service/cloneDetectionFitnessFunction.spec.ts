import type { FunctionBody } from "@miragon/architecture-testing/domain";
import { describe, expect, it } from "vitest";

import { functionReport } from "../../fitness/domain/report";
import { measure } from "../../fitness/service/measurement";
import type { CloneInventory, CloneSource } from "../domain/cloneInventory";
import type { CloneSources } from "../port/CloneSources";
import { createCloneDetectionFitnessFunction } from "./cloneDetectionFitnessFunction";

const NOTHING: CloneInventory = {
    sources: [],
    workspaceDirs: [],
    typePins: [],
    specHelperCalls: [],
};

class InMemoryCloneSources implements CloneSources {
    constructor(private readonly inventoryByRoot: Readonly<Record<string, CloneInventory>>) {}

    read(repoRoot: string): CloneInventory {
        return this.inventoryByRoot[repoRoot] ?? NOTHING;
    }
}

const HOME = "libs/core/src/domain/decide.ts";
const COPY = "apps/host/src/service/decide.ts";

function sourceWith(path: string, body: Partial<FunctionBody>): CloneSource {
    return {
        path,
        functionBodies: [
            { name: "decide", line: 1, nodes: 40, shape: "SHAPE", enclosing: [], ...body },
        ],
        statementLists: [],
        typeAliases: [],
        memberLists: [],
    };
}

function inventory(sources: CloneSource[], fields: Partial<CloneInventory> = {}): CloneInventory {
    return { ...NOTHING, sources, workspaceDirs: ["libs/core", "apps/host"], ...fields };
}

const HOME_ONLY = inventory([sourceWith(HOME, {})]);
const COPIED = inventory([sourceWith(HOME, {}), sourceWith(COPY, { name: "decideCopy" })]);

function functionWith(inventoryByRoot: Record<string, CloneInventory>) {
    return createCloneDetectionFitnessFunction({
        sources: new InMemoryCloneSources(inventoryByRoot),
    });
}

function reportOf(inventoryByRoot: Record<"base" | "head", CloneInventory>) {
    const fitnessFunction = functionWith(inventoryByRoot);
    const [head, base] = (["head", "base"] as const).map((root) =>
        measure(fitnessFunction, {
            repoRoot: root,
            commit: root,
            changeBase: root,
            defaultBranchBase: root,
        }),
    );
    return functionReport(fitnessFunction, head, { source: "checkout", measurement: base });
}

describe("the clone detection fitness function", () => {
    it("marks a copy new when the branch writes a function's body again in another workspace", () => {
        const report = reportOf({ base: HOME_ONLY, head: COPIED });

        expect(report.outcome).toEqual({
            kind: "measured",
            findings: [
                expect.objectContaining({
                    path: COPY,
                    line: 1,
                    group: "function-bodies",
                    status: "new",
                }),
            ],
            resolved: [],
        });
    });

    it("keeps a copy existing when its functions move inside their files", () => {
        const report = reportOf({
            base: COPIED,
            head: inventory([
                sourceWith(HOME, { line: 30 }),
                sourceWith(COPY, { name: "decideCopy", line: 12 }),
            ]),
        });

        expect(report.outcome).toEqual({
            kind: "measured",
            findings: [expect.objectContaining({ path: COPY, line: 12, status: "existing" })],
            resolved: [],
        });
    });

    it("resolves a copy when one side changes", () => {
        const report = reportOf({
            base: COPIED,
            head: inventory([sourceWith(HOME, { shape: "CHANGED" }), sourceWith(COPY, {})]),
        });

        expect(report.outcome).toEqual({
            kind: "measured",
            findings: [],
            resolved: [expect.objectContaining({ path: COPY })],
        });
    });

    it("keeps a copy the branch pins listed as existing, in the explained group", () => {
        const report = reportOf({
            base: COPIED,
            head: { ...COPIED, typePins: [{ path: COPY, pinnedPath: HOME }] },
        });

        expect(report.outcome).toEqual({
            kind: "measured",
            findings: [
                expect.objectContaining({ path: COPY, group: "explained", status: "existing" }),
            ],
            resolved: [],
        });
    });

    it("declares a group for every finding and stays out of a pull request's changes", () => {
        const fitnessFunction = functionWith({});

        expect(fitnessFunction.groups?.map(({ id }) => id)).toEqual([
            "function-bodies",
            "restated-members",
            "type-aliases",
            "statement-runs",
            "explained",
        ]);
        expect(fitnessFunction.changesView).toBe("full-report-only");
    });
});
