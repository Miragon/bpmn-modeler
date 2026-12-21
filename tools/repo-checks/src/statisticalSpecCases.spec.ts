import { SPEC_FILE } from "@miragon/architecture-testing";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";

import { runsEveryStatisticalCase, statisticalCases } from "../../../vitest.shared";

import { GitMutationSources } from "./mutationScore/adapter/out/gitMutationSources";
import { mutationTargets } from "./mutationScore/domain/mutationTargets";

const REPO_ROOT = join(__dirname, "../../..");
// A spec runs for every mutant it covers; below this a loop costs a mutation run little.
const MANY_CASES = 100;
const READS_SPECS = { timeout: 30_000 };

type Constants = ReadonlyMap<string, ts.Expression>;

function numberOf(
    expression: ts.Expression,
    constants: Constants,
    seen = new Set<string>(),
): number | undefined {
    if (ts.isNumericLiteral(expression)) return Number(expression.text);
    if (ts.isParenthesizedExpression(expression)) {
        return numberOf(expression.expression, constants, seen);
    }
    if (ts.isIdentifier(expression)) {
        const initializer = constants.get(expression.text);
        if (initializer === undefined || seen.has(expression.text)) return undefined;
        return numberOf(initializer, constants, new Set([...seen, expression.text]));
    }
    if (ts.isBinaryExpression(expression)) {
        const left = numberOf(expression.left, constants, seen);
        const right = numberOf(expression.right, constants, seen);
        if (left === undefined || right === undefined) return undefined;
        switch (expression.operatorToken.kind) {
            case ts.SyntaxKind.PlusToken:
                return left + right;
            case ts.SyntaxKind.MinusToken:
                return left - right;
            case ts.SyntaxKind.AsteriskToken:
                return left * right;
            default:
                return undefined;
        }
    }
    return undefined;
}

function constantsOf(source: ts.SourceFile): Constants {
    const constants = new Map<string, ts.Expression>();
    const visit = (node: ts.Node): void => {
        if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Const) !== 0) {
            for (const declaration of node.declarations) {
                if (ts.isIdentifier(declaration.name) && declaration.initializer) {
                    constants.set(declaration.name.text, declaration.initializer);
                }
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return constants;
}

const INCLUSIVE = new Set([
    ts.SyntaxKind.LessThanEqualsToken,
    ts.SyntaxKind.GreaterThanEqualsToken,
]);
const COMPARISONS = new Set([
    ts.SyntaxKind.LessThanToken,
    ts.SyntaxKind.GreaterThanToken,
    ...INCLUSIVE,
]);

/** How often a `for` loop over a counter runs, when its start and its bound are fixed numbers. */
function forLoopCount(loop: ts.ForStatement, constants: Constants): number | undefined {
    const { initializer, condition } = loop;
    if (
        initializer === undefined ||
        !ts.isVariableDeclarationList(initializer) ||
        initializer.declarations.length !== 1 ||
        condition === undefined ||
        !ts.isBinaryExpression(condition) ||
        !COMPARISONS.has(condition.operatorToken.kind)
    ) {
        return undefined;
    }
    const [counter] = initializer.declarations;
    const start = counter.initializer && numberOf(counter.initializer, constants);
    const countsLeft = condition.left.getText() === counter.name.getText();
    const bound = numberOf(countsLeft ? condition.right : condition.left, constants);
    if (start === undefined || bound === undefined) return undefined;
    return Math.abs(bound - start) + (INCLUSIVE.has(condition.operatorToken.kind) ? 1 : 0);
}

/** The length of `Array.from({ length })` with a mapper, when it is a fixed number. */
function arrayFromCount(call: ts.CallExpression, constants: Constants): number | undefined {
    const [shape, mapper] = call.arguments;
    if (
        !ts.isPropertyAccessExpression(call.expression) ||
        call.expression.getText() !== "Array.from" ||
        mapper === undefined ||
        shape === undefined ||
        !ts.isObjectLiteralExpression(shape)
    ) {
        return undefined;
    }
    const length = shape.properties.find(
        (property): property is ts.PropertyAssignment =>
            ts.isPropertyAssignment(property) && property.name.getText() === "length",
    );
    return length && numberOf(length.initializer, constants);
}

// Seeds and generators carry these words in their names throughout the specs.
const DRAWS_CASES = /seed|random/i;

function drawsCases(node: ts.Node): boolean {
    return (
        (ts.isIdentifier(node) && DRAWS_CASES.test(node.text)) ||
        (ts.forEachChild(node, (child) => drawsCases(child) || undefined) ?? false)
    );
}

/** Loops and generated case lists that draw a fixed count of many seeded cases, as `line: count`. */
function fixedCaseCounts(text: string): string[] {
    const source = ts.createSourceFile("spec.ts", text, ts.ScriptTarget.Latest, true);
    const constants = constantsOf(source);
    const found: string[] = [];
    const visit = (node: ts.Node): void => {
        const count = ts.isForStatement(node)
            ? forLoopCount(node, constants)
            : ts.isCallExpression(node)
              ? arrayFromCount(node, constants)
              : undefined;
        if (count !== undefined && count >= MANY_CASES && drawsCases(node)) {
            const { line } = source.getLineAndCharacterOfPosition(node.getStart());
            found.push(`${line + 1}: ${count}`);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

function mutatedUnitSpecs(): string[] {
    const sources = new GitMutationSources();
    const tracked = sources.trackedFiles(REPO_ROOT);
    const targets = mutationTargets(
        sources.workspaces(REPO_ROOT),
        tracked,
        sources.mutationScope(REPO_ROOT).mutated,
    );
    return tracked.filter(
        (path) =>
            targets.some(({ dir }) => path.startsWith(`${dir}/src/`)) &&
            SPEC_FILE.test(path) &&
            !path.includes(".browser."),
    );
}

describe("a fixed count of many cases in a spec", () => {
    it.each([
        {
            case: "a loop to a literal",
            text: "for (let seed = 0; seed < 1000; seed++) {}",
            found: ["1: 1000"],
        },
        {
            case: "a loop to a constant, from a constant start",
            text: "const FIRST = 1;\nconst COUNT = 200;\nfor (let chunk = FIRST; chunk < FIRST + COUNT; chunk += 50) {\n    it(`seeds ${chunk}`, () => mergeOf(randomVersions(chunk)));\n}",
            found: ["3: 200"],
        },
        {
            case: "an inclusive loop",
            text: "for (let seed = 1; seed <= 150; seed++) {}",
            found: ["1: 150"],
        },
        {
            case: "a loop counting down",
            text: "for (let seed = 500; seed > 0; seed--) {}",
            found: ["1: 500"],
        },
        {
            case: "a loop with its bound written first",
            text: "for (let seed = 0; 1000 > seed; seed++) {}",
            found: ["1: 1000"],
        },
        {
            case: "a generated case list",
            text: "const cases = Array.from({ length: 1_500 }, (_, at) => textOf(seeded(at)));",
            found: ["1: 1500"],
        },
        { case: "a few cases", text: "for (let seed = 0; seed < 99; seed++) {}", found: [] },
        {
            case: "a count from the helper",
            text: "const CASES = statisticalCases(1000);\nfor (let seed = 0; seed < CASES; seed++) {}",
            found: [],
        },
        {
            case: "a loop over a computed bound",
            text: "for (let seed = 0; seed < seeds.length; seed++) {}",
            found: [],
        },
        {
            case: "a long input built without a seed",
            text: "const text = Array.from({ length: 1200 }, (_, at) => `<l${at}/>`).join();",
            found: [],
        },
        {
            case: "a loop drawing from a generator",
            text: "const random = seededRandom(1599);\nfor (let sample = 0; sample < 5000; sample++) random();",
            found: ["2: 5000"],
        },
        {
            case: "an array without a mapper",
            text: "const runs = Array.from({ length: 5000 });",
            found: [],
        },
    ])("is found in $case", ({ text, found }) => {
        expect(fixedCaseCounts(text)).toEqual(found);
    });

    // Reads every spec of the mutated workspaces, beside the other workers of a full run.
    it(
        "is in no unit spec of a workspace Stryker mutates: take the count from statisticalCases (vitest.shared.ts)",
        READS_SPECS,
        () => {
            const fixed = mutatedUnitSpecs().flatMap((path) => {
                const text = readFileSync(join(REPO_ROOT, path), "utf8");
                // Parsing every spec would take seconds; one that names no seed draws none.
                if (!DRAWS_CASES.test(text)) return [];
                return fixedCaseCounts(text).map((at) => `${path}:${at}`);
            });

            expect(fixed).toEqual([]);
        },
    );
});

describe("a statistical spec's case count", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it.each([
        { setting: undefined, full: 1000, cases: 1000, every: true },
        { setting: "50", full: 1000, cases: 50, every: false },
        { setting: "50", full: 20, cases: 20, every: true },
        { setting: "200", full: 200, cases: 200, every: true },
        { setting: "1000", full: 200, cases: 200, every: true },
        { setting: "0", full: 1000, cases: 1000, every: true },
        { setting: "many", full: 1000, cases: 1000, every: true },
    ])("is $cases of $full with the setting $setting", ({ setting, full, cases, every }) => {
        vi.stubEnv("STATISTICAL_SPEC_CASES", setting);

        expect(statisticalCases(full)).toBe(cases);
        expect(runsEveryStatisticalCase(full)).toBe(every);
    });
});
