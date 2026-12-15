import * as ts from "typescript";

export interface ShapeReading {
    /** What an identifier that is no property name reads as. */
    readonly identifier: (name: string) => string;
    readonly literals: "kept" | "erased";
}

// A property name says which member is read or written, which a renamed copy keeps.
function isPropertyName(node: ts.Identifier, parent: ts.Node): boolean {
    if (ts.isPropertyAccessExpression(parent)) {
        return parent.name === node;
    }
    if (ts.isQualifiedName(parent)) {
        return parent.right === node;
    }
    if (ts.isBindingElement(parent)) {
        return parent.propertyName === node;
    }
    return (
        (ts.isPropertyAssignment(parent) ||
            ts.isPropertyDeclaration(parent) ||
            ts.isPropertySignature(parent) ||
            ts.isMethodDeclaration(parent) ||
            ts.isMethodSignature(parent) ||
            ts.isGetAccessorDeclaration(parent) ||
            ts.isSetAccessorDeclaration(parent) ||
            ts.isEnumMember(parent) ||
            ts.isJsxAttribute(parent)) &&
        parent.name === node
    );
}

function literalShape(node: ts.Node, kept: boolean): string | undefined {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        return kept ? JSON.stringify(node.text) : '"s"';
    }
    if (ts.isJsxText(node)) {
        return kept ? JSON.stringify(node.text.replace(/\s+/g, " ").trim()) : '"s"';
    }
    if (ts.isNumericLiteral(node) || ts.isBigIntLiteral(node)) {
        return kept ? node.text : "0";
    }
    if (ts.isRegularExpressionLiteral(node)) {
        return kept ? node.text : "/r/";
    }
    if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
        return kept ? `t${JSON.stringify(node.text)}` : "t";
    }
    return undefined;
}

// What a node's kind and children do not say: these nodes hold their operator or keyword as a field.
function fieldMark(node: ts.Node): string {
    if (
        ts.isPrefixUnaryExpression(node) ||
        ts.isPostfixUnaryExpression(node) ||
        ts.isTypeOperatorNode(node)
    ) {
        return `:${node.operator}`;
    }
    if (ts.isVariableDeclarationList(node)) {
        return `:${node.flags & ts.NodeFlags.BlockScoped}`;
    }
    if (ts.isHeritageClause(node)) {
        return `:${node.token}`;
    }
    return ts.isMetaProperty(node) ? `:${node.keywordToken}` : "";
}

/** One text per syntax tree: equal for two nodes that differ only in what `reading` erases, comments and layout. */
export function syntaxShape(node: ts.Node, parent: ts.Node, reading: ShapeReading): string {
    if (ts.isIdentifier(node)) {
        return isPropertyName(node, parent) ? `.${node.text}` : reading.identifier(node.text);
    }
    if (ts.isPrivateIdentifier(node)) {
        return node.text;
    }
    const literal = literalShape(node, reading.literals === "kept");
    if (literal !== undefined) {
        return literal;
    }
    const children: string[] = [];
    ts.forEachChild(node, (child) => {
        children.push(syntaxShape(child, node, reading));
    });
    return `(${node.kind}${fieldMark(node)} ${children.join(" ")})`;
}
