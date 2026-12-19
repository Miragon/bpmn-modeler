import * as ts from "typescript";

import type { TypeAliasBody } from "../domain/typeAliasBody";
import { lineOf } from "./functionUnits";
import { parseSource } from "./parseSource";
import { syntaxShape } from "./syntaxShape";

function nodeCount(node: ts.Node): number {
    let count = 1;
    ts.forEachChild(node, (child) => {
        count += nodeCount(child);
    });
    return count;
}

function isStringLiteralType(node: ts.TypeNode): boolean {
    return ts.isLiteralTypeNode(node) && ts.isStringLiteral(node.literal);
}

function aliasBody(alias: ts.TypeAliasDeclaration, sourceFile: ts.SourceFile): TypeAliasBody {
    const parameters = alias.typeParameters ?? [];
    // A renamed copy renames itself and its parameters; any other name it holds is the same type.
    const ownNames = new Map(parameters.map(({ name }, index) => [name.text, `T${index}`]));
    ownNames.set(alias.name.text, "SELF");
    const shape = syntaxShape(alias.type, alias, {
        identifier: (name) => ownNames.get(name) ?? `i:${name}`,
        literals: "kept",
    });
    return {
        name: alias.name.text,
        line: lineOf(sourceFile, alias.name.getStart(sourceFile)),
        nodes: nodeCount(alias.type),
        shape: `<${parameters.length}>${shape}`,
        stringLiteralsOnly: ts.isUnionTypeNode(alias.type)
            ? alias.type.types.every(isStringLiteralType)
            : isStringLiteralType(alias.type),
    };
}

/** Syntax only: every type alias in source order; a type parameter's constraint and default are not part of its shape. */
export function readTypeAliasBodies(fileName: string, text: string): TypeAliasBody[] {
    const sourceFile = parseSource(fileName, text);
    const aliases: TypeAliasBody[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isTypeAliasDeclaration(node)) {
            aliases.push(aliasBody(node, sourceFile));
        }
        ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return aliases;
}
