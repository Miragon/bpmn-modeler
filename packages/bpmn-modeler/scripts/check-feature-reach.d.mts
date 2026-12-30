import type { Plugin } from "vite";

import type { ReachChunk } from "./chunkReach.mjs";

export const FEATURE_ENTRY_FILES: readonly string[];

export interface FeatureReachOptions {
    importsOf: (moduleId: string) => readonly string[];
    sourceDir?: string;
}

export function featureReachViolations(
    chunks: readonly ReachChunk[],
    options: FeatureReachOptions,
): string[];

export function featureReachCheck(): Plugin;
