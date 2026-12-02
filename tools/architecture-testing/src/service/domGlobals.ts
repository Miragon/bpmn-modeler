import * as ts from "typescript";

import { DOM_LIB_FILE } from "../domain/fileKinds";

export interface DomGlobalReference {
    readonly file: string;
    /** 1-based. */
    readonly line: number;
    readonly name: string;
}

/**
 * Each identifier in the given files, in a value or a type position, whose symbol is a
 * global that only TypeScript's default `lib.dom*.d.ts` files declare. A global that the
 * program's `@types` also declare, as Node's declare `navigator`, `Event` and `URL`, is
 * not DOM-only. Members of DOM types are not globals, so a property name never counts.
 */
export function domOnlyReferences(
    program: ts.Program,
    fileNames: readonly string[],
): DomGlobalReference[] {
    const checker = program.getTypeChecker();
    const isDomOnlyGlobal = (symbol: ts.Symbol): boolean => {
        const declarations = symbol.declarations ?? [];
        return (
            declarations.length > 0 &&
            declarations.every(
                (declaration) =>
                    isGlobalDeclaration(declaration) &&
                    isDomLibFile(program, declaration.getSourceFile()),
            )
        );
    };
    return fileNames.flatMap((file) => {
        const sourceFile = program.getSourceFile(file);
        if (sourceFile === undefined) {
            throw new Error(`${file} is not in the program`);
        }
        const references: DomGlobalReference[] = [];
        const visit = (node: ts.Node): void => {
            if (ts.isIdentifier(node)) {
                const symbol = referencedSymbol(checker, node);
                if (symbol !== undefined && isDomOnlyGlobal(symbol)) {
                    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
                    references.push({ file, line: line + 1, name: node.text });
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(sourceFile);
        return references;
    });
}

/** `{ window }` and `const { document } = globalThis` name the property, not a local. */
function referencedSymbol(checker: ts.TypeChecker, node: ts.Identifier): ts.Symbol | undefined {
    const { parent } = node;
    if (ts.isShorthandPropertyAssignment(parent)) {
        return checker.getShorthandAssignmentValueSymbol(parent);
    }
    if (ts.isBindingElement(parent) && parent.propertyName === undefined && parent.name === node) {
        return checker.getTypeAtLocation(parent.parent).getProperty(node.text);
    }
    return checker.getSymbolAtLocation(node);
}

/** Declared at the top of its file: a lib's global, not a member or a local. */
function isGlobalDeclaration(declaration: ts.Declaration): boolean {
    const statement = ts.isVariableDeclaration(declaration)
        ? declaration.parent.parent
        : declaration;
    return ts.isSourceFile(statement.parent);
}

function isDomLibFile(program: ts.Program, sourceFile: ts.SourceFile): boolean {
    return program.isSourceFileDefaultLibrary(sourceFile) && DOM_LIB_FILE.test(sourceFile.fileName);
}
