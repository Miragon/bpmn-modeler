import * as ts from "typescript";

export interface GuardedType {
    readonly name: string;
    /** The absolute path of the module that exports it, its home: only this file may compare it. */
    readonly module: string;
}

export interface GuardedValueComparison {
    readonly file: string;
    /** 1-based. */
    readonly line: number;
    readonly typeName: string;
}

interface GuardedValues extends GuardedType {
    readonly values: ReadonlySet<string>;
}

const EQUALITY_OPERATORS = new Set([
    ts.SyntaxKind.EqualsEqualsToken,
    ts.SyntaxKind.EqualsEqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsToken,
    ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);
const NULLISH = ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Void;

/**
 * Each comparison (`===`, `!==`, `==`, `!=`, `case`) of a guarded type's value with a string
 * literal outside the type's home. A union whose literals all belong to a guarded type counts
 * as that type. A registered type is read from the program on every run, so a renamed or
 * widened one throws instead of matching nothing.
 */
export function guardedValueComparisons(
    program: ts.Program,
    guardedTypes: readonly GuardedType[],
    fileNames: readonly string[],
): GuardedValueComparison[] {
    const checker = program.getTypeChecker();
    const allGuarded = guardedTypes.map((type) => ({ ...type, values: valuesOf(program, type) }));
    return fileNames.flatMap((file) => {
        const sourceFile = program.getSourceFile(file);
        if (sourceFile === undefined) {
            throw new Error(`${file} is not in the program`);
        }
        const guarded = allGuarded.filter(({ module }) => module !== file);
        const comparisons: GuardedValueComparison[] = [];
        const visit = (node: ts.Node): void => {
            for (const { at, compared, literal } of literalComparisonsOf(node)) {
                // Asking the checker is slow, and no other literal compiles against a guarded type.
                if (!guarded.some(({ values }) => values.has(literal))) {
                    continue;
                }
                const literals = comparedLiteralsOf(checker, compared, guarded);
                const type = guarded.find(({ values }) =>
                    literals?.every((value) => values.has(value)),
                );
                if (type !== undefined) {
                    const { line } = sourceFile.getLineAndCharacterOfPosition(at.getStart());
                    comparisons.push({ file, line: line + 1, typeName: type.name });
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(sourceFile);
        return comparisons;
    });
}

interface LiteralComparison {
    readonly at: ts.Node;
    readonly compared: ts.Expression;
    readonly literal: string;
}

function literalComparisonsOf(node: ts.Node): LiteralComparison[] {
    if (ts.isBinaryExpression(node) && EQUALITY_OPERATORS.has(node.operatorToken.kind)) {
        return [
            ...comparisonWith(node.right, node.left, node),
            ...comparisonWith(node.left, node.right, node),
        ];
    }
    return ts.isSwitchStatement(node)
        ? node.caseBlock.clauses
              .filter(ts.isCaseClause)
              .flatMap((clause) => comparisonWith(clause.expression, node.expression, clause))
        : [];
}

function comparisonWith(
    literal: ts.Expression,
    compared: ts.Expression,
    at: ts.Node,
): LiteralComparison[] {
    if (ts.isParenthesizedExpression(literal)) {
        return comparisonWith(literal.expression, compared, at);
    }
    return ts.isStringLiteralLike(literal) ? [{ at, compared, literal: literal.text }] : [];
}

/**
 * The declared literals decide, because after `tab !== "diff"` an unrelated
 * `"view" | "diff"` narrows to `"view"`, a `SurfaceMode` literal. The narrowed
 * type decides when a guard can turn the declared type into the guarded one:
 * `unknown`, `string`, or a wider union holding all of it (`Engine | "both"`).
 */
function comparedLiteralsOf(
    checker: ts.TypeChecker,
    node: ts.Expression,
    guarded: readonly GuardedValues[],
): string[] | undefined {
    const declared = stringLiteralsOf(checker, declaredTypeOf(checker, node));
    const holdsGuardedType =
        declared !== undefined &&
        guarded.some(({ values }) => [...values].every((value) => declared.includes(value)));
    return declared !== undefined && !holdsGuardedType
        ? declared
        : stringLiteralsOf(checker, checker.getTypeAtLocation(node));
}

/** The type a reference was declared with, before control flow narrowed it. */
function declaredTypeOf(checker: ts.TypeChecker, node: ts.Expression): ts.Type {
    if (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) {
        return declaredTypeOf(checker, node.expression);
    }
    const symbol = declaredSymbolOf(checker, node);
    return symbol ? checker.getTypeOfSymbol(symbol) : checker.getTypeAtLocation(node);
}

function declaredSymbolOf(checker: ts.TypeChecker, node: ts.Expression): ts.Symbol | undefined {
    if (ts.isIdentifier(node)) {
        return checker.getSymbolAtLocation(node);
    }
    if (ts.isPropertyAccessExpression(node)) {
        return propertyOf(checker, node.expression, node.name.text);
    }
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
        return propertyOf(checker, node.expression, node.argumentExpression.text);
    }
    return undefined;
}

function propertyOf(
    checker: ts.TypeChecker,
    owner: ts.Expression,
    name: string,
): ts.Symbol | undefined {
    return checker.getPropertyOfType(
        checker.getNonNullableType(declaredTypeOf(checker, owner)),
        name,
    );
}

/** `undefined` unless the type, nullish parts removed, holds only string literals. */
function stringLiteralsOf(checker: ts.TypeChecker, type: ts.Type): string[] | undefined {
    const resolved =
        type.flags & ts.TypeFlags.TypeParameter ? checker.getBaseConstraintOfType(type) : type;
    if (!resolved) {
        return undefined;
    }
    const parts = (resolved.isUnion() ? resolved.types : [resolved]).filter(
        (part) => !(part.flags & NULLISH),
    );
    const literals = parts.filter((part) => part.isStringLiteral());
    return parts.length > 0 && literals.length === parts.length
        ? literals.map(({ value }) => value)
        : undefined;
}

function valuesOf(program: ts.Program, { name, module }: GuardedType): ReadonlySet<string> {
    const sourceFile = program.getSourceFile(module);
    if (!sourceFile) {
        throw new Error(`Guarded type ${name}: ${module} is not in the program.`);
    }
    const checker = program.getTypeChecker();
    const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
    const exported = moduleSymbol
        ? checker.getExportsOfModule(moduleSymbol).find((symbol) => symbol.name === name)
        : undefined;
    if (!exported) {
        throw new Error(`Guarded type ${name}: ${module} exports no ${name}.`);
    }
    const declared =
        exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    const literals = stringLiteralsOf(checker, checker.getDeclaredTypeOfSymbol(declared));
    if (!literals) {
        throw new Error(`Guarded type ${name}: ${module} exports no union of string literals.`);
    }
    return new Set(literals);
}
