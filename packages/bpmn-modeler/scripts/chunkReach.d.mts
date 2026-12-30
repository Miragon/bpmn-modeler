export interface ReachChunk {
    fileName: string;
    facadeModuleId: string | null;
    imports: readonly string[];
    dynamicImports: readonly string[];
    moduleIds: readonly string[];
}
