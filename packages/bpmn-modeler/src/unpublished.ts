// In-repo clients only: a tsconfig path, no package.json export and no lib-build entry, so
// npm users never see it. A client composes its own modeler from the editing segments and its own
// designer and viewer from their features, each without the host capabilities it cannot offer.
export { createDesignerFrom } from "./composition/presets/createDesignerFrom";
export { createModelerFrom } from "./composition/presets/createModelerFrom";
export { createViewerFrom } from "./composition/presets/createViewerFrom";
export { designerFeatures } from "./composition/presets/designerFeatures";
export { viewerFeatures } from "./composition/presets/viewerFeatures";
export { canvasBasics, editingTools, engineBasics } from "./composition/presets/editingSegments";
export { templateUnlinking } from "./templateUnlinking/adapter/in/templateUnlinkingFeature";
export type { LostEditReport } from "./kernel/domain/lostEdit";
export type { SurfaceLossOptions } from "./kernel/port/surfaceLossOptions";
export { editingLockOf } from "./kernel/service/editingLock";
export type { EditingLockAccessor } from "./kernel/service/editingLock";
