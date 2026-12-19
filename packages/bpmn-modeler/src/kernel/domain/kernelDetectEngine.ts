import {
    detectEngine as detectLibraryEngine,
    type DetectedEngine as LibraryDetectedEngine,
} from "@miragon/bpmn-modeler-types/domain";

// The root publishes `detectEngine` and `DetectedEngine` from `./detectEngine` under semver; these
// are separate declarations, so the tag stays out of the root.
/** @experimental The engine a diagram declares, or `undefined` for an untagged one. */
export type DetectedEngine = LibraryDetectedEngine;

/**
 * @experimental Reads the engine from the diagram's `modeler:executionPlatform`, so a kernel
 * client can pass `engine` to `createSurfaceModeSession` without loading a preset entry.
 */
export function detectEngine(xml: string): DetectedEngine {
    return detectLibraryEngine(xml);
}
