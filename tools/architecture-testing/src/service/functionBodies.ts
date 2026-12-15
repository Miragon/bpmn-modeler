import * as ts from "typescript";

import type { FunctionBody } from "../domain/functionBody";
import { isFunctionUnit, isTypeOnly, lineOf, unitName, unitPosition } from "./functionUnits";
import { parseSource } from "./parseSource";
import { type ShapeReading, syntaxShape } from "./syntaxShape";

const NAMES_AND_LITERALS_ERASED: ShapeReading = { identifier: () => "$", literals: "erased" };

function countedNodes(node: ts.Node): number {
    let count = 1;
    ts.forEachChild(node, (child) => {
        if (!isTypeOnly(child) && !ts.isTypeParameterDeclaration(child)) {
            count += countedNodes(child);
        }
    });
    return count;
}

/** Syntax only: every function, method, accessor, constructor and arrow function with a body, in source order. */
export function readFunctionBodies(fileName: string, text: string): FunctionBody[] {
    const sourceFile = parseSource(fileName, text);
    const bodies: FunctionBody[] = [];
    const visit = (node: ts.Node, parent: ts.Node, enclosing: readonly number[]): void => {
        let around = enclosing;
        if (isFunctionUnit(node)) {
            around = [...enclosing, bodies.length];
            bodies.push({
                name: unitName(node, parent),
                line: lineOf(sourceFile, unitPosition(node, sourceFile)),
                nodes: countedNodes(node.body),
                shape: syntaxShape(node.body, node, NAMES_AND_LITERALS_ERASED),
                enclosing,
            });
        }
        ts.forEachChild(node, (child) => visit(child, node, around));
    };
    visit(sourceFile, sourceFile, []);
    return bodies;
}
