import type { Plugin } from "vite";

import type { ReachChunk } from "./chunkReach.mjs";

export function modePureViolations(chunks: readonly ReachChunk[]): string[];

export function modePureCheck(): Plugin;
