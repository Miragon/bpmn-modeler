import * as ts from "typescript";

import { compareText } from "../domain/compareText";
import { SPEC_FILE } from "../domain/fileKinds";
import type { SourceFile } from "../domain/sourceFile";
import type { SpecHelperCalls } from "../domain/specHelperCalls";
import { DeclarationFinder } from "./declarationGraph";
import { type ImportedBinding, importedBindings } from "./moduleSymbols";
import { parseSource } from "./parseSource";
import type { PathAlias } from "./pathAliases";

export interface SpecHelperCallOptions {
    readonly aliases?: readonly PathAlias[];
}

type NamedImport = ImportedBinding & { readonly imported: string };

function isNamedImport(binding: ImportedBinding | undefined): binding is NamedImport {
    return binding?.imported !== undefined;
}

// A suite of shared cases registers its tests when the spec calls it bare, as `describe` is called.
function calledImport(
    statement: ts.Statement,
    bindings: ReadonlyMap<string, ImportedBinding>,
): NamedImport | undefined {
    if (
        !ts.isExpressionStatement(statement) ||
        !ts.isCallExpression(statement.expression) ||
        !ts.isIdentifier(statement.expression.expression)
    ) {
        return undefined;
    }
    const binding = bindings.get(statement.expression.expression.text);
    return isNamedImport(binding) ? binding : undefined;
}

/**
 * Syntax only: every spec that calls an imported function of the tree as a statement of its top
 * level, resolved through barrels and `aliases`. A function another package declares, such as
 * vitest's `describe`, is none.
 */
export function findSpecHelperCalls(
    tree: readonly SourceFile[],
    { aliases = [] }: SpecHelperCallOptions = {},
): SpecHelperCalls[] {
    const specs = tree.filter(({ path }) => SPEC_FILE.test(path));
    if (specs.length === 0) {
        return [];
    }
    const declarations = DeclarationFinder.of(tree, { aliases });
    return specs.flatMap(({ path, text }) => {
        const sourceFile = parseSource(path, text);
        const bindings = importedBindings(sourceFile);
        const declaringFiles = ({ specifier, imported }: NamedImport): string[] =>
            declarations.declaringFiles(path, specifier, imported);
        const helpers = new Map<string, { file: string; name: string }>();
        for (const statement of sourceFile.statements) {
            const called = calledImport(statement, bindings);
            if (called !== undefined) {
                for (const file of declaringFiles(called)) {
                    helpers.set(`${file}#${called.imported}`, { file, name: called.imported });
                }
            }
        }
        if (helpers.size === 0) {
            return [];
        }
        const importedFiles = [...bindings.values()].filter(isNamedImport).flatMap(declaringFiles);
        return [
            {
                path,
                importedFiles: [...new Set(importedFiles)].sort(compareText),
                helpers: [...helpers.values()],
            },
        ];
    });
}
