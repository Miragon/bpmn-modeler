import { TEMPLATE_KEYS } from "@miragon/bpmn-modeler-types/domain";

export const CHOOSER_TEXTS = {
    title: "Element Templates",
    close: "Close",
    search: "Search templates...",
    oneProperty: "{count} property",
    manyProperties: "{count} properties",
    noSelection: "Select a template to see its details",
    apply: "Apply Template",
} as const;

/** Every key the chooser overlay passes to translate(). */
export const CHOOSER_KEYS: readonly string[] = [...Object.values(CHOOSER_TEXTS), ...TEMPLATE_KEYS];
