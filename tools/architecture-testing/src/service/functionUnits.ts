import * as ts from "typescript";

export type FunctionUnit =
    | ts.FunctionDeclaration
    | ts.FunctionExpression
    | ts.ArrowFunction
    | ts.MethodDeclaration
    | ts.ConstructorDeclaration
    | ts.AccessorDeclaration;

export function isFunctionUnit(node: ts.Node): node is FunctionUnit & { body: ts.Node } {
    return (
        (ts.isFunctionDeclaration(node) ||
            ts.isFunctionExpression(node) ||
            ts.isArrowFunction(node) ||
            ts.isMethodDeclaration(node) ||
            ts.isConstructorDeclaration(node) ||
            ts.isGetAccessorDeclaration(node) ||
            ts.isSetAccessorDeclaration(node)) &&
        node.body !== undefined
    );
}

// An expression in a heritage clause is a value, though TypeScript files it as a type node.
export function isTypeOnly(node: ts.Node): boolean {
    return ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node);
}

export function propertyNameText(name: ts.Node | undefined): string | undefined {
    if (
        name !== undefined &&
        (ts.isIdentifier(name) ||
            ts.isPrivateIdentifier(name) ||
            ts.isStringLiteral(name) ||
            ts.isNumericLiteral(name))
    ) {
        return name.text;
    }
    return undefined;
}

// The cached trees carry no parent pointers, so the walk hands the parent down.
function holderName(parent: ts.Node): string | undefined {
    if (
        ts.isVariableDeclaration(parent) ||
        ts.isPropertyAssignment(parent) ||
        ts.isPropertyDeclaration(parent)
    ) {
        return propertyNameText(parent.name);
    }
    return undefined;
}

export function unitName(node: FunctionUnit, parent: ts.Node): string {
    if (ts.isConstructorDeclaration(node)) {
        return "constructor";
    }
    if (ts.isArrowFunction(node)) {
        return holderName(parent) ?? "anonymous";
    }
    return propertyNameText(node.name) ?? holderName(parent) ?? "anonymous";
}

export function lineOf(sourceFile: ts.SourceFile, position: number): number {
    return sourceFile.getLineAndCharacterOfPosition(position).line + 1;
}

export function unitPosition(node: FunctionUnit, sourceFile: ts.SourceFile): number {
    if (ts.isArrowFunction(node)) {
        return node.equalsGreaterThanToken.getStart(sourceFile);
    }
    return (node.name ?? node).getStart(sourceFile);
}
