/**
 * bpmn-js DI module that replaces the default popup menu for the
 * `bpmn-js-create-append-anything` plugin with a custom two-panel overlay.
 *
 * The left panel shows a searchable, filterable list of element templates.
 * The right panel shows standard BPMN elements organised by category.
 *
 * Register as an `additionalModule` when creating the bpmn-js modeler:
 * ```ts
 * import { AppendMenuModule } from "@miragon/bpmn-modeler-append-menu";
 *
 * new BpmnModeler({ additionalModules: [AppendMenuModule] });
 * ```
 */
import { AppendMenuOverride } from "./adapter/in/AppendMenuOverride";
import "./append-menu.css";

export { getPopupMenuContext } from "./adapter/in/upstreamInternals/popupMenuInternals";
export type { PopupMenuContext } from "./adapter/in/upstreamInternals/popupMenuInternals";
export { PLAIN_ENTRY_ACTION_BY_BPMN_TYPE } from "./domain/plainEntryCatalog";
export { isTemplatePopupEntry, templateIdOfEntryKey } from "./domain/templatePopupEntry";
export { APPEND_MENU_KEYS } from "./domain/appendMenuTexts";
export { applyFavouriteBpmnElements, hasAppendMenu } from "./service/favourites";
export type { AppendMenuInjector } from "./service/favourites";

export const AppendMenuModule = {
    __init__: ["appendMenuOverride"],
    appendMenuOverride: ["type", AppendMenuOverride],
};
