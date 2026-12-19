import type { ElementTemplateView } from "@miragon/bpmn-modeler-types";

import type {
    BpmnElementGroup,
    EnrichedTemplateEntry,
    PopupMenuEntry,
} from "../domain/popupMenuEntries";

interface TemplateEntryOptions {
    appliesTo?: string[];
    category?: { id: string; name: string };
    search?: PopupMenuEntry["search"];
    description?: string;
    template?: Partial<ElementTemplateView>;
    presetId?: string;
}

export function templateEntry(
    id: string,
    label: string,
    options: TemplateEntryOptions = {},
): EnrichedTemplateEntry {
    return {
        id: `append.template-${id}`,
        entry: {
            label,
            description: options.description,
            search: options.search,
            action: () => {},
        },
        template: {
            id,
            name: label,
            appliesTo: options.appliesTo ?? [],
            category: options.category,
            properties: [],
            ...options.template,
        },
        presetId: options.presetId,
    };
}

export function group(
    id: string,
    name: string,
    entries: [entryId: string, label: string, extra?: Partial<PopupMenuEntry>][],
): BpmnElementGroup {
    return {
        id,
        name,
        entries: entries.map(([entryId, label, extra]) => ({
            id: entryId,
            entry: { label, action: () => {}, ...extra },
        })),
    };
}
