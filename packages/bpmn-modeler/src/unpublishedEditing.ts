// In-repo clients only, like `unpublished.ts`: a tsconfig path, no package.json export and no
// lib-build entry. Kept apart from `unpublished.ts`, whose presets a static import would pull into
// the BPMN page's first chunk.
export { editingLockOf } from "./kernel/service/editingLock";
export { isReadableBy } from "./kernel/service/diagramTextReadability";
export { peerPresenceOf } from "./peerPresence/service/peerPresenceAccessor";
export {
    lastReloadFullImportReason,
    lastReloadKeptHistory,
    lastReloadPatched,
    redrawDiagram,
} from "./kernel/service/diagramReloads";
