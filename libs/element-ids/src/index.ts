/**
 * bpmn-js DI module that generates element IDs from element names: the rows of
 * a review for a host to show in its own panel (`elementIds.list()`) and their
 * rename (`elementIds.rename()`), "Generate from name" under the properties
 * panel's ID field, and IDs that follow their names when
 * `elementIds.configure({ followName: true })` is set. IDs follow the lint rule
 * `@miragon/rules/element-id-naming` through the convention the lint stack hands
 * in with `elementIds.configure({ convention })`.
 */
import "./elementIds.css";

export { ElementIdsModule } from "./composition/ElementIdsModule";
export type { IdConvention } from "./domain/convention";
export { ID_FROM_NAME_KEYS } from "./domain/idFromNameTexts";
export type {
    ElementIdOptions,
    ElementIdProposal,
    ElementIdsService,
} from "./service/ElementIdsService";
export {
    applyElementIdSettings,
    hasSurfaceElementIds,
    proposeSurfaceElementIds,
    renameSurfaceElementIds,
} from "./service/surfaceElementIds";
export type { ElementIdsInjector } from "./service/surfaceElementIds";
