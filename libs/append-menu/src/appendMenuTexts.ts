import { TEMPLATE_KEYS } from "@miragon/bpmn-modeler-types/domain";

export const APPEND_MENU_TEXTS = {
    search: "Search...",
    paletteTitle: "BPMN",
    collapse: "Collapse",
    expand: "Expand",
    favourites: "Favourites",
    otherGroup: "Other",
} as const;

/** Every key the append menu passes to translate(), its template list and hover card included. */
export const APPEND_MENU_KEYS: readonly string[] = [
    ...Object.values(APPEND_MENU_TEXTS),
    ...TEMPLATE_KEYS,
];
