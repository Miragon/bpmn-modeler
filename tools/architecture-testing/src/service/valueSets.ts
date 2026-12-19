import * as ts from "typescript";

import { parseSource } from "./parseSource";
import { readAlternationValues } from "../domain/regexAlternations";

export interface ValueSetLiteral {
    readonly line: number;
    readonly values: readonly string[];
    /** Read from a regular expression literal's alternation, whose values may be expanded. */
    readonly inPattern: boolean;
    /** The class property the set initializes, or the property a `=` writes it to. */
    readonly assignedMember?: string;
}

function isPlainString(node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral {
    return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
}

function unwrapParentheses(node: ts.Expression): ts.Expression {
    return ts.isParenthesizedExpression(node) ? unwrapParentheses(node.expression) : node;
}

function isOrChain(node: ts.Node): node is ts.BinaryExpression {
    return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.BarBarToken;
}

function orOperands(node: ts.Expression): ts.Expression[] {
    const unwrapped = unwrapParentheses(node);
    return isOrChain(unwrapped)
        ? [...orOperands(unwrapped.left), ...orOperands(unwrapped.right)]
        : [unwrapped];
}

interface StringComparison {
    readonly subject: string;
    readonly value: string;
}

function stringComparison(node: ts.Expression, tree: ts.SourceFile): StringComparison | undefined {
    if (
        !ts.isBinaryExpression(node) ||
        node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken
    ) {
        return undefined;
    }
    const { left, right } = node;
    if (isPlainString(right) && !isPlainString(left)) {
        return { subject: left.getText(tree), value: right.text };
    }
    if (isPlainString(left) && !isPlainString(right)) {
        return { subject: right.getText(tree), value: left.text };
    }
    return undefined;
}

function chainValues(chain: ts.BinaryExpression, tree: ts.SourceFile): string[] | undefined {
    const comparisons = orOperands(chain).map((operand) => stringComparison(operand, tree));
    if (
        !comparisons.every((comparison): comparison is StringComparison => comparison !== undefined)
    ) {
        return undefined;
    }
    const [first] = comparisons;
    return comparisons.every(({ subject }) => subject === first.subject)
        ? comparisons.map(({ value }) => value)
        : undefined;
}

function definedOrNothing(values: readonly (string | undefined)[]): string[] | undefined {
    return values.length > 0 && values.every((value) => value !== undefined)
        ? [...values]
        : undefined;
}

function arrayValues(node: ts.ArrayLiteralExpression): string[] | undefined {
    return definedOrNothing(
        node.elements.map((element) => (isPlainString(element) ? element.text : undefined)),
    );
}

function unionValues(node: ts.UnionTypeNode): string[] | undefined {
    return definedOrNothing(
        node.types.map((member) =>
            ts.isLiteralTypeNode(member) && ts.isStringLiteral(member.literal)
                ? member.literal.text
                : undefined,
        ),
    );
}

function valuesOf(node: ts.Node, tree: ts.SourceFile): string[] | undefined {
    if (ts.isArrayLiteralExpression(node)) {
        return arrayValues(node);
    }
    if (ts.isUnionTypeNode(node)) {
        return unionValues(node);
    }
    return isOrChain(node) ? chainValues(node, tree) : undefined;
}

function patternOf(literal: ts.RegularExpressionLiteral): string {
    return literal.text.slice(1, literal.text.lastIndexOf("/"));
}

function setsOf(node: ts.Node, tree: ts.SourceFile): Omit<ValueSetLiteral, "line">[] {
    if (ts.isRegularExpressionLiteral(node)) {
        return readAlternationValues(patternOf(node)).map((values) => ({
            values,
            inPattern: true,
        }));
    }
    const values = valuesOf(node, tree);
    return values === undefined ? [] : [{ values, inPattern: false }];
}

function isTypeWrapper(
    node: ts.Node,
): node is ts.AsExpression | ts.SatisfiesExpression | ts.ParenthesizedExpression {
    return (
        ts.isAsExpression(node) ||
        ts.isSatisfiesExpression(node) ||
        ts.isParenthesizedExpression(node)
    );
}

function initializedProperty(holder: ts.Node, value: ts.Node): string | undefined {
    return ts.isPropertyDeclaration(holder) &&
        holder.initializer === value &&
        !ts.isComputedPropertyName(holder.name)
        ? holder.name.text
        : undefined;
}

function writtenProperty(holder: ts.Node, value: ts.Node): string | undefined {
    return ts.isBinaryExpression(holder) &&
        holder.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        holder.right === value &&
        ts.isPropertyAccessExpression(holder.left)
        ? holder.left.name.text
        : undefined;
}

function memberAssigned(holder: ts.Node, value: ts.Node): string | undefined {
    return initializedProperty(holder, value) ?? writtenProperty(holder, value);
}

/** Syntax only: a set is read where it is written, never through a type or a constant it names. */
export function readValueSets(fileName: string, text: string): ValueSetLiteral[] {
    const tree = parseSource(fileName, text);
    const sets: ValueSetLiteral[] = [];
    const visit = (node: ts.Node, assignedMember?: string): void => {
        const found = setsOf(node, tree);
        if (found.length > 0) {
            const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
            const assigned = assignedMember === undefined ? {} : { assignedMember };
            sets.push(...found.map((set) => ({ line: line + 1, ...set, ...assigned })));
        }
        // Only the maximal chain is a set; the parse has no parent pointers to tell a nested one later.
        if (isOrChain(node)) {
            orOperands(node).forEach((operand) => visit(operand));
        } else {
            const passedOn = isTypeWrapper(node) ? assignedMember : undefined;
            ts.forEachChild(node, (child) => visit(child, memberAssigned(node, child) ?? passedOn));
        }
    };
    visit(tree);
    return sets;
}
