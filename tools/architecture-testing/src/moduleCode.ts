import * as ts from "typescript";

import { bindingNames, isImport } from "./moduleSymbols";
import { parseSource } from "./parseSource";

export interface CodeStatement {
    /** The names it declares; none for a statement such as a call or an export list. */
    readonly names: readonly string[];
    /** Its tokens joined by a space, so comments and whitespace do not count. */
    readonly code: string;
}

/** The top-level statements other than imports and re-exports (`export … from`), in source order. */
export function readModuleCode(fileName: string, text: string): CodeStatement[] {
    const sourceFile = parseSource(fileName, text);
    return sourceFile.statements
        .filter((statement) => !isImport(statement) && !isReExport(statement))
        .map((statement) => ({
            names: declaredNames(statement),
            code: tokensOf(statement, sourceFile).join(" "),
        }));
}

function isReExport(statement: ts.Statement): boolean {
    return ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined;
}

function declaredNames(statement: ts.Statement): string[] {
    if (ts.isVariableStatement(statement)) {
        return statement.declarationList.declarations.flatMap(({ name }) => bindingNames(name));
    }
    const { name } = statement as Partial<ts.DeclarationStatement>;
    return name !== undefined && ts.isIdentifier(name) ? [name.text] : [];
}

// Literals and template parts are leaves, so a `//` inside one stays code.
function tokensOf(node: ts.Node, sourceFile: ts.SourceFile): string[] {
    const children = node.getChildren(sourceFile);
    if (children.length === 0) {
        const token = node.getText(sourceFile);
        return token === "" ? [] : [token];
    }
    return children.flatMap((child) => tokensOf(child, sourceFile));
}
