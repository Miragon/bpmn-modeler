import { posix } from "node:path";

import { isRelative, resolveWithSuffixes } from "../domain/importGraph";
import type { ImportEdge, ImportGraph } from "../domain/importGraph";
import type { SourceFile } from "../domain/sourceFile";
import { readModuleImports } from "./moduleImports";

export function buildImportGraph(tree: readonly SourceFile[]): ImportGraph {
    const files = tree.map(({ path }) => path);
    const known = new Set(files);
    const edges = tree.flatMap(({ path, text }) =>
        readModuleImports(path, text).map(({ specifier, typeOnly, line }): ImportEdge => {
            const to = isRelative(specifier)
                ? resolveRelativeImport(path, specifier, known)
                : undefined;
            return to === undefined
                ? { from: path, specifier, typeOnly, line }
                : { from: path, specifier, typeOnly, line, to };
        }),
    );
    return { files, edges };
}

export function resolveRelativeImport(
    fromFile: string,
    specifier: string,
    known: ReadonlySet<string>,
): string | undefined {
    return resolveWithSuffixes(posix.join(posix.dirname(fromFile), specifier), known);
}
