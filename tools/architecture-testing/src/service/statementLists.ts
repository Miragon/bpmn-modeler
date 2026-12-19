import * as ts from "typescript";

import type { StatementList } from "../domain/statementList";
import { isFunctionUnit, lineOf } from "./functionUnits";
import { parseSource } from "./parseSource";
import { type ShapeReading, syntaxShape } from "./syntaxShape";

const NAMES_ERASED: ShapeReading = { identifier: () => "$", literals: "kept" };

function holdsStatements(node: ts.Node): node is ts.Block | ts.CaseOrDefaultClause {
    return ts.isBlock(node) || ts.isCaseClause(node) || ts.isDefaultClause(node);
}

// A block only groups statements and an empty statement does nothing, so neither adds weight.
function isCountedStatement({ kind }: ts.Node): boolean {
    return (
        (kind >= ts.SyntaxKind.FirstStatement && kind <= ts.SyntaxKind.LastStatement) ||
        kind === ts.SyntaxKind.FunctionDeclaration ||
        kind === ts.SyntaxKind.ClassDeclaration
    );
}

function statementCount(node: ts.Node): number {
    let count = isCountedStatement(node) ? 1 : 0;
    ts.forEachChild(node, (child) => {
        count += statementCount(child);
    });
    return count;
}

/**
 * Syntax only: the statements of every block, `case` and `default` clause inside a function, in
 * source order. `enclosing` counts the file's functions as `readFunctionBodies` lists them.
 */
export function readStatementLists(fileName: string, text: string): StatementList[] {
    const sourceFile = parseSource(fileName, text);
    const lists: StatementList[] = [];
    let functions = 0;
    const visit = (node: ts.Node, enclosing: readonly number[]): void => {
        let around = enclosing;
        if (isFunctionUnit(node)) {
            around = [...enclosing, functions];
            functions += 1;
        }
        if (around.length > 0 && holdsStatements(node)) {
            lists.push({
                enclosing: around,
                statements: node.statements.map((statement) => ({
                    line: lineOf(sourceFile, statement.getStart(sourceFile)),
                    statements: statementCount(statement),
                    shape: syntaxShape(statement, node, NAMES_ERASED),
                })),
            });
        }
        ts.forEachChild(node, (child) => visit(child, around));
    };
    visit(sourceFile, []);
    return lists;
}
