import type {
    FunctionBody,
    MemberList,
    StatementList,
    TypeAliasBody,
} from "@miragon/architecture-testing/domain";
import { describe, expect, it } from "vitest";

import { cloneFindings } from "./cloneFindings";
import type { CloneInventory, CloneSource } from "./cloneInventory";

const WORKSPACES = ["libs/core", "libs/shared"];
const CORE = "libs/core/src/domain/rule.ts";
const CORE_TOO = "libs/core/src/service/use.ts";
const SHARED = "libs/shared/src/domain/copy.ts";
const SCRIPT = "scripts/build.mjs";

function body(name: string, line: number, shape = "BODY"): FunctionBody {
    return { name, line, nodes: 42, shape, enclosing: [] };
}

function alias(name: string, line: number): TypeAliasBody {
    return { name, line, nodes: 12, shape: "ALIAS", stringLiteralsOnly: false };
}

function members(name: string | undefined, line: number, ...list: string[]): MemberList {
    return { line, ...(name === undefined ? {} : { name }), members: list, relatedNames: [] };
}

/** Three statements of one shape each, heavy enough to count, inside the file's first function. */
function run(line: number): StatementList {
    return {
        enclosing: [0],
        statements: ["A", "B", "C"].map((shape, index) => ({
            line: line + index,
            statements: 2,
            shape,
        })),
    };
}

function source(path: string, fields: Partial<CloneSource>): CloneSource {
    return {
        path,
        functionBodies: [],
        statementLists: [],
        typeAliases: [],
        memberLists: [],
        ...fields,
    };
}

function findingsOf(sources: CloneSource[], pins: Partial<CloneInventory> = {}) {
    return cloneFindings({
        sources,
        workspaceDirs: WORKSPACES,
        typePins: [],
        specHelperCalls: [],
        ...pins,
    });
}

describe("the clone findings", () => {
    it("report one function body in two workspaces as one finding at its first occurrence", () => {
        expect(
            findingsOf([
                source(SHARED, { functionBodies: [body("decideCopy", 9)] }),
                source(CORE, { functionBodies: [body("decide", 3)] }),
            ]),
        ).toEqual([
            {
                key: `function body: ${CORE} decide ≈ ${SHARED} decideCopy`,
                path: CORE,
                paths: [CORE, SHARED],
                pathOrder: "code-unit",
                line: 3,
                group: "function-bodies",
                message: `\`decide\` has the body of \`decideCopy\` at \`${SHARED}:9\` (42 nodes)`,
            },
        ]);
    });

    it("name every other occurrence of a body, a folder outside the workspaces counting as one", () => {
        const [finding] = findingsOf([
            source(CORE, { functionBodies: [body("decide", 3), body("decideAgain", 30)] }),
            source(SCRIPT, { functionBodies: [body("anonymous", 7)] }),
        ]);

        expect(finding).toMatchObject({
            key: `function body: ${CORE} decide ≈ ${CORE} decideAgain ≈ ${SCRIPT} anonymous`,
            paths: [CORE, CORE, SCRIPT],
            message: `\`decide\` has the body of \`decideAgain\` at \`${CORE}:30\`, \`anonymous\` at \`${SCRIPT}:7\` (42 nodes)`,
        });
    });

    it("report no function body written twice in one workspace", () => {
        expect(
            findingsOf([
                source(CORE, { functionBodies: [body("decide", 3)] }),
                source(CORE_TOO, { functionBodies: [body("decideCopy", 9)] }),
            ]),
        ).toEqual([]);
    });

    it("report one type alias in two files, of one workspace too", () => {
        expect(
            findingsOf([
                source(CORE, { typeAliases: [alias("Reveal", 4)] }),
                source(CORE_TOO, { typeAliases: [alias("RevealPayload", 8)] }),
            ]),
        ).toEqual([
            {
                key: `type alias: ${CORE} Reveal ≈ ${CORE_TOO} RevealPayload`,
                path: CORE,
                paths: [CORE, CORE_TOO],
                pathOrder: "code-unit",
                line: 4,
                group: "type-aliases",
                message: `\`Reveal\` has the type of \`RevealPayload\` at \`${CORE_TOO}:8\``,
            },
        ]);
    });

    it("report two declarations of two workspaces where one restates the other's members", () => {
        expect(
            findingsOf([
                source(CORE, {
                    memberLists: [members("Target", 4, "id: string", "at: Place", "x: X")],
                }),
                source(SHARED, {
                    memberLists: [members(undefined, 8, "id: string", "at: Place", "x: X", "y: Y")],
                }),
            ]),
        ).toEqual([
            {
                key: `members: ${CORE} Target ≈ ${SHARED} type literal`,
                path: CORE,
                paths: [CORE, SHARED],
                pathOrder: "code-unit",
                line: 4,
                group: "restated-members",
                message: `\`Target\` shares 3 members with \`type literal\` at \`${SHARED}:8\`: \`id: string\` · \`at: Place\` · \`x: X\``,
            },
        ]);
    });

    it("name the first five shared members and count the rest", () => {
        const seven = ["a: A", "b: B", "c: C", "d: D", "e: E", "f: F", "g: G"];
        const [finding] = findingsOf([
            source(CORE, { memberLists: [members("Target", 4, ...seven)] }),
            source(SHARED, { memberLists: [members("Copy", 8, ...seven)] }),
        ]);

        expect(finding.message).toBe(
            `\`Target\` shares 7 members with \`Copy\` at \`${SHARED}:8\`: \`a: A\` · \`b: B\` · \`c: C\` · \`d: D\` · \`e: E\` and 2 more`,
        );
    });

    it("name all of five shared members", () => {
        const five = ["a: A", "b: B", "c: C", "d: D", "e: E"];
        const [finding] = findingsOf([
            source(CORE, { memberLists: [members("Target", 4, ...five)] }),
            source(SHARED, { memberLists: [members("Copy", 8, ...five)] }),
        ]);

        expect(finding.message).toBe(
            `\`Target\` shares 5 members with \`Copy\` at \`${SHARED}:8\`: \`a: A\` · \`b: B\` · \`c: C\` · \`d: D\` · \`e: E\``,
        );
    });

    it("report a cluster of three declarations once, with the range its pairs share", () => {
        const [finding, ...others] = findingsOf([
            source(CORE, {
                memberLists: [members("Narrow", 4, "id: string", "at: Place", "x: X")],
            }),
            source(CORE_TOO, {
                memberLists: [members("Hub", 5, "id: string", "at: Place", "x: X", "y: Y", "z: Z")],
            }),
            source(SHARED, {
                memberLists: [members("Wide", 8, "id: string", "at: Place", "x: X", "y: Y")],
            }),
        ]);

        expect(others).toEqual([]);
        expect(finding).toMatchObject({
            key: `members: ${CORE} Narrow ≈ ${CORE_TOO} Hub ≈ ${SHARED} Wide`,
            line: 4,
            group: "restated-members",
            message: `\`Narrow\` and 2 more share members pair by pair, 3 to 4 each: \`Hub\` at \`${CORE_TOO}:5\`, \`Wide\` at \`${SHARED}:8\`; in every pair \`id: string\` · \`at: Place\` · \`x: X\``,
        });
    });

    it("leave out the common members of a cluster whose pairs share different ones", () => {
        const [finding] = findingsOf([
            source(CORE, { memberLists: [members("Left", 4, "a: A", "b: B", "c: C")] }),
            source(SHARED, {
                memberLists: [members("Hub", 8, "a: A", "b: B", "c: C", "x: X", "y: Y", "z: Z")],
            }),
            source(SCRIPT, { memberLists: [members("Right", 2, "x: X", "y: Y", "z: Z")] }),
        ]);

        expect(finding.message).toBe(
            `\`Left\` and 2 more share members pair by pair, 3 each: \`Hub\` at \`${SHARED}:8\`, \`Right\` at \`${SCRIPT}:2\``,
        );
    });

    it("report no members restated inside one workspace", () => {
        expect(
            findingsOf([
                source(CORE, {
                    memberLists: [members("Target", 4, "id: string", "at: Place", "x: X")],
                }),
                source(CORE_TOO, {
                    memberLists: [members("Copy", 8, "id: string", "at: Place", "x: X")],
                }),
            ]),
        ).toEqual([]);
    });

    it("report one run of statements in two files of one workspace", () => {
        expect(
            findingsOf([
                source(CORE, {
                    functionBodies: [body("decide", 3, "ONE")],
                    statementLists: [run(4)],
                }),
                source(CORE_TOO, {
                    functionBodies: [body("use", 8, "TWO")],
                    statementLists: [run(12)],
                }),
            ]),
        ).toEqual([
            {
                key: `statements: ${CORE} decide ≈ ${CORE_TOO} use`,
                path: CORE,
                paths: [CORE, CORE_TOO],
                pathOrder: "code-unit",
                line: 4,
                group: "statement-runs",
                message: `3 statements in a row of \`decide\`, also in \`use\` at \`${CORE_TOO}:12\``,
            },
        ]);
    });

    it.each([
        { case: "two workspaces", other: SHARED },
        { case: "one file", other: CORE },
    ])("report no run of statements in $case", ({ other }) => {
        const first = { functionBodies: [body("decide", 3, "ONE")], statementLists: [run(4)] };
        const second = { functionBodies: [body("use", 8, "TWO")], statementLists: [run(12)] };
        const sources =
            other === CORE
                ? [
                      source(CORE, {
                          functionBodies: [...first.functionBodies, ...second.functionBodies],
                          statementLists: [run(4), { ...run(12), enclosing: [1] }],
                      }),
                  ]
                : [source(CORE, first), source(other, second)];

        expect(findingsOf(sources)).toEqual([]);
    });

    it("set a run of statements a pin holds aside as explained", () => {
        const [finding] = findingsOf(
            [
                source(CORE, {
                    functionBodies: [body("decide", 3, "ONE")],
                    statementLists: [run(4)],
                }),
                source(CORE_TOO, {
                    functionBodies: [body("use", 8, "TWO")],
                    statementLists: [run(12)],
                }),
            ],
            { typePins: [{ path: CORE, pinnedPath: CORE_TOO }] },
        );

        expect(finding.group).toBe("explained");
    });

    it.each([
        {
            case: "a type equality pin",
            pins: { typePins: [{ path: SHARED, pinnedPath: CORE }] },
        },
        {
            case: "two specs that run one helper",
            pins: {
                specHelperCalls: [
                    {
                        path: "libs/core/src/domain/rule.spec.ts",
                        importedFiles: [CORE],
                        helpers: [
                            { file: "libs/core/src/testing/cases.ts", name: "describeCases" },
                        ],
                    },
                    {
                        path: "libs/shared/src/domain/copy.spec.ts",
                        importedFiles: [SHARED],
                        helpers: [
                            { file: "libs/core/src/testing/cases.ts", name: "describeCases" },
                        ],
                    },
                ],
            },
        },
    ])("set a copy that $case holds aside as explained, whatever it copies", ({ pins }) => {
        const findings = findingsOf(
            [
                source(CORE, {
                    functionBodies: [body("decide", 3)],
                    typeAliases: [alias("Reveal", 4)],
                    memberLists: [members("Target", 5, "id: string", "at: Place", "x: X")],
                }),
                source(SHARED, {
                    functionBodies: [body("decideCopy", 9)],
                    typeAliases: [alias("RevealPayload", 10)],
                    memberLists: [members("Copy", 11, "id: string", "at: Place", "x: X")],
                }),
            ],
            pins,
        );

        expect(
            findings.map(({ key, group }) => `${group} — ${key.slice(0, key.indexOf(":"))}`),
        ).toEqual(["explained — function body", "explained — type alias", "explained — members"]);
    });

    it("keep a group open that a pin holds only in part", () => {
        const [finding] = findingsOf(
            [
                source(CORE, { functionBodies: [body("decide", 3)] }),
                source(SHARED, { functionBodies: [body("decideCopy", 9)] }),
                source(SCRIPT, { functionBodies: [body("decideThird", 1)] }),
            ],
            { typePins: [{ path: SHARED, pinnedPath: CORE }] },
        );

        expect(finding.group).toBe("function-bodies");
    });
});
