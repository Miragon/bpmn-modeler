import type Modeler from "bpmn-js/lib/Modeler";
import type NavigatedViewer from "bpmn-js/lib/NavigatedViewer";

// Each loader imports its base only when called, so a client that never calls `modelerBase`
// bundles no Modeler once its bundler drops the unused export, and resolves bpmn-js through
// this package's dependency instead of installing it.

/** @experimental bpmn-js's `Modeler`, the editing base for `createSurface`, imported on call. */
export async function modelerBase(): Promise<typeof Modeler> {
    return (await import("bpmn-js/lib/Modeler")).default;
}

/** @experimental bpmn-js's `NavigatedViewer`, the viewing base for `createSurface`, imported on call. */
export async function viewerBase(): Promise<typeof NavigatedViewer> {
    return (await import("bpmn-js/lib/NavigatedViewer")).default;
}
