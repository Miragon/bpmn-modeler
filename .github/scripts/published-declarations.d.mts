import type { CompilerOptions } from "typescript";

interface InlinedLibrary {
    name: string;
    sourceRoot: string;
}

export function emittedDeclarationPaths(options: {
    tsconfigPath: string;
    packageRoot: string;
    outDir: string;
    entryRoot: string;
    inlinedLibraries: readonly InlinedLibrary[];
}): Record<string, string[]>;
export function declarationRollupOptions(options: {
    packageRoot: string;
    entryDeclarations: readonly string[];
    inlinedLibraries: readonly InlinedLibrary[];
}): {
    tsconfigPath: string;
    entryRoot: string;
    pathsToAliases: false;
    beforeWriteFile: (filePath: string, content: string) => { content: string } | undefined;
    bundleTypes: {
        bundledPackages: string[];
        extractorConfig: {
            compiler: {
                overrideTsconfig: { compilerOptions: { paths: Record<string, string[]> } };
            };
        };
        invokeOptions: { typescriptCompilerFolder: string };
    };
};
export const STRICT_CONSUMER_OPTIONS: CompilerOptions;
export function withoutAmbientModules(declarations: string): string;
export function publishedDeclarationFiles(packageRoot: string): string[];
export function strictDeclarationErrors(declarationFiles: readonly string[]): string[];
