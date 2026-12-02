import * as ts from "typescript";

import { bindingNames, isImport } from "./moduleSymbols";

export interface CodeStatement {
    /** The names it declares; none for a statement such as a call or an export list. */
    readonly names: readonly string[];
    /** Its tokens joined by a space, so comments and whitespace do not count. */
    readonly code: string;
}

/** The top-level statements other than imports and re-exports (`export … from`), in source order. */
export function readModuleCode(fileName: string, text: string): CodeStatement[] {
    // Not parseSource: its cache would keep the tree of every historical text a replay reads.
    const sourceFile = ts.createSourceFile(fileName, text, {
        languageVersion: ts.ScriptTarget.Latest,
        jsDocParsingMode: ts.JSDocParsingMode.ParseNone,
    });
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

/**
 * Literals and template parts are tokens of the tree, so a `//` inside one stays code. The text
 * between a node's children holds only trivia and punctuation, which the scanner reads without
 * context; `getChildren` would build a node for each of those tokens and keep it on the tree.
 */
function tokensOf(statement: ts.Statement, sourceFile: ts.SourceFile): string[] {
    const tokens: string[] = [];
    const skipTrivia = true;
    const scanner = ts.createScanner(
        ts.ScriptTarget.Latest,
        skipTrivia,
        sourceFile.languageVariant,
        sourceFile.text,
    );
    const scan = (start: number, end: number): void => {
        scanner.resetTokenState(start);
        while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken && scanner.getTokenStart() < end) {
            tokens.push(scanner.getTokenText());
        }
    };
    const visit = (node: ts.Node): void => {
        if (ts.isToken(node)) {
            tokens.push(node.getText(sourceFile));
            return;
        }
        let gapStart = node.pos;
        ts.forEachChild(node, (child) => {
            scan(gapStart, child.pos);
            visit(child);
            gapStart = child.end;
        });
        scan(gapStart, node.end);
    };
    visit(statement);
    return tokens;
}
