import type { Plugin } from "vite";

import type { ReachChunk } from "./chunkReach.mjs";

export const PLUGIN_FREE_ENTRY_FILES: readonly string[];

export function pluginsFreeViolations(chunks: readonly ReachChunk[]): string[];

export function pluginsFreeCheck(): Plugin;
