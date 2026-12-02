import { dirname, join, resolve } from "node:path";
import * as ts from "typescript";

import { configsFrom, DOM_LIB_FILE } from "./compilerProgram";
import { readTypeProgram } from "./typeProgram";

export interface DomGlobalReference {
    readonly file: string;
    /** 1-based. */
    readonly line: number;
    readonly name: string;
}

// A config whose `include` matches nothing compiles nothing; it is not refused.
const NO_INPUTS_FOUND = 18003;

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

/**
 * `domOnlyReferences` with each file read in the program of the first config, the
 * workspace's `tsconfig.json` first and then the configs it references, that compiles
 * it: that config's `lib` and `types` decide what is DOM-only. A file no config compiles,
 * or a config the compiler refuses, throws, as no program answers for it.
 */
export function readDomOnlyReferences(
    workspaceDir: string,
    fileNames: readonly string[],
): DomGlobalReference[] {
    const rootConfig = join(workspaceDir, "tsconfig.json");
    const configs = (ts.sys.fileExists(rootConfig) ? configsFrom(rootConfig) : []).map(
        (config) => ({ config, compiles: new Set(compiledFiles(config)) }),
    );
    const filesByConfig = new Map<string, string[]>();
    for (const file of fileNames) {
        const owner = configs.find(({ compiles }) => compiles.has(normalized(file)));
        if (owner === undefined) {
            throw new Error(`${file}: no config compiles it, from ${rootConfig} on`);
        }
        filesByConfig.set(owner.config, [...(filesByConfig.get(owner.config) ?? []), file]);
    }
    return [...filesByConfig].flatMap(([config, files]) =>
        domOnlyReferences(readTypeProgram(config, { files }), files),
    );
}

function compiledFiles(configPath: string): string[] {
    const { config } = ts.readConfigFile(configPath, ts.sys.readFile);
    const { fileNames, errors } = ts.parseJsonConfigFileContent(
        config,
        ts.sys,
        dirname(configPath),
        undefined,
        configPath,
    );
    const refusals = errors.filter(({ code }) => code !== NO_INPUTS_FOUND);
    if (refusals.length > 0) {
        throw new Error(
            `${configPath}: ${refusals.map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, "\n")).join("; ")}`,
        );
    }
    return fileNames.map(normalized);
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

function normalized(path: string): string {
    return resolve(path).replace(/\\/g, "/");
}
