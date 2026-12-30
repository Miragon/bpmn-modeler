import type { Plugin } from "vite";

import type { ReachChunk } from "./chunkReach.mjs";

export function designPureViolations(chunks: readonly ReachChunk[]): string[];

export function designPureCheck(): Plugin;
