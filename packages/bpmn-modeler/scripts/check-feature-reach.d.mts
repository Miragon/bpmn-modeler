import type { Plugin } from "vite";

export const FEATURE_ENTRY_FILES: readonly string[];

export interface ReachChunk {
    fileName: string;
    facadeModuleId: string | null;
    imports: readonly string[];
    dynamicImports: readonly string[];
    moduleIds: readonly string[];
}

export interface FeatureReachOptions {
    importsOf: (moduleId: string) => readonly string[];
    sourceDir?: string;
}

export function featureReachViolations(
    chunks: readonly ReachChunk[],
    options: FeatureReachOptions,
): string[];

export function featureReachCheck(): Plugin;
