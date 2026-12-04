export function emittedDeclarationPaths(options: {
    tsconfigPath: string;
    packageRoot: string;
    outDir: string;
    entryRoot: string;
    inlinedLibraries: readonly { name: string; sourceRoot: string }[];
}): Record<string, string[]>;
export function withoutAmbientModules(declarations: string): string;
export function publishedDeclarationFiles(packageRoot: string): string[];
export function strictDeclarationErrors(declarationFiles: readonly string[]): string[];
