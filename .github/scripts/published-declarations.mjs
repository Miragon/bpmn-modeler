// The declaration roll-up of the npm packages @miragon/bpmn-modeler and @miragon/dmn-modeler:
// their vite configs build it with these helpers, and their `check:strict-dts` runs this file.
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript";

import { isEntryPoint } from "./entry-point.mjs";

function isLibrarySpecifier(specifier, libraryName) {
    return specifier === libraryName || specifier.startsWith(`${libraryName}/`);
}

// API Extractor resolves an inlined workspace library to its `.ts` source and copies the source
// text: constructor bodies and initializers then land in an ambient file. These paths send it to
// the declarations tsc emitted for the library under `outDir` instead. They replace the
// tsconfig's paths of each library, which API Extractor would read relative to the package.
export function emittedDeclarationPaths({
    tsconfigPath,
    packageRoot,
    outDir,
    entryRoot,
    inlinedLibraries,
}) {
    const { options } = ts.getParsedCommandLineOfConfigFile(
        tsconfigPath,
        {},
        {
            ...ts.sys,
            onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
                throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
            },
        },
    );
    const pathsBase = options.baseUrl ?? options.pathsBasePath;
    const emitted = (sourcePath) =>
        resolve(outDir, relative(entryRoot, sourcePath)).replace(/\.tsx?$/, "");
    const configuredPaths = Object.entries(options.paths ?? {});
    return Object.fromEntries(
        inlinedLibraries.flatMap(({ name, sourceRoot }) => [
            [`${name}/*`, [emitted(resolve(packageRoot, sourceRoot, "*"))]],
            ...configuredPaths
                .filter(([specifier]) => isLibrarySpecifier(specifier, name))
                .map(([specifier, targets]) => [
                    specifier,
                    targets.map((target) => emitted(resolve(pathsBase, target))),
                ]),
        ]),
    );
}

// unplugin-dts appends the `declare module` blocks of our shims for untyped dependencies to every
// roll-up. In a consumer's program they augment modules that have no types, which fails to compile.
export function withoutAmbientModules(declarations) {
    const source = ts.createSourceFile("entry.d.ts", declarations, ts.ScriptTarget.Latest, true);
    const ambientModules = source.statements.filter(
        (statement) => ts.isModuleDeclaration(statement) && ts.isStringLiteral(statement.name),
    );
    if (ambientModules.length === 0) return declarations;
    let kept = "";
    let from = 0;
    for (const ambientModule of ambientModules) {
        kept += declarations.slice(from, ambientModule.getFullStart());
        from = ambientModule.end;
    }
    kept += declarations.slice(from);
    return `${kept.trimEnd()}\n`;
}

// What a consumer gets who keeps the compiler defaults, skipLibCheck included, and turns on strict.
const CONSUMER_OPTIONS = {
    strict: true,
    skipLibCheck: false,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    types: [],
};

export function publishedDeclarationFiles(packageRoot) {
    const manifest = JSON.parse(readFileSync(resolve(packageRoot, "package.json"), "utf8"));
    return Object.values(manifest.exports ?? {})
        .filter((target) => typeof target === "object" && typeof target.types === "string")
        .map((target) => resolve(packageRoot, target.types));
}

function cachingCompilerHost() {
    const host = ts.createCompilerHost(CONSUMER_OPTIONS);
    const readSourceFile = host.getSourceFile.bind(host);
    const sourceFiles = new Map();
    host.getSourceFile = (fileName, ...rest) => {
        if (!sourceFiles.has(fileName)) {
            sourceFiles.set(fileName, readSourceFile(fileName, ...rest));
        }
        return sourceFiles.get(fileName);
    };
    return host;
}

// One program per file, because a consumer imports one entry and gets none of the others' globals.
export function strictDeclarationErrors(declarationFiles) {
    const host = cachingCompilerHost();
    return declarationFiles.flatMap((declarationFile) => {
        const program = ts.createProgram([declarationFile], CONSUMER_OPTIONS, host);
        const diagnostics = ts.getPreEmitDiagnostics(program);
        if (diagnostics.length === 0) return [];
        return [
            ts.formatDiagnostics(diagnostics, {
                getCanonicalFileName: (fileName) => fileName,
                getCurrentDirectory: () => process.cwd(),
                getNewLine: () => "\n",
            }),
        ];
    });
}

if (isEntryPoint(import.meta.url)) {
    const declarationFiles = publishedDeclarationFiles(process.cwd());
    const errors = strictDeclarationErrors(declarationFiles);
    if (errors.length > 0) {
        console.error(
            "check-strict-dts: a consumer with skipLibCheck: false and strict: true cannot compile against these declarations:\n" +
                errors.join(""),
        );
        process.exitCode = 1;
    } else {
        console.log(
            `check-strict-dts: ${declarationFiles.length} declaration entries compile with skipLibCheck: false and strict: true.`,
        );
    }
}
