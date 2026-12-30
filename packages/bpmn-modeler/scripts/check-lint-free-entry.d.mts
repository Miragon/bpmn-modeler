import type { Plugin } from "vite";

import type { ReachChunk } from "./chunkReach.mjs";

export function lintFreeViolations(chunks: readonly ReachChunk[]): string[];

export function lintFreeCheck(): Plugin;
