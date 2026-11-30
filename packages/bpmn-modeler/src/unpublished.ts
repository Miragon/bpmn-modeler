// In-repo clients only: a tsconfig path, no package.json export and no lib-build entry, so
// npm users never see it. A client composes its own modeler from the editing segments.
export { createModelerFrom } from "./composition/presets/createModelerFrom";
export { canvasBasics, editingTools, engineBasics } from "./composition/presets/editingSegments";
export { templateUnlinking } from "./templateUnlinking/adapter/in/templateUnlinkingFeature";
