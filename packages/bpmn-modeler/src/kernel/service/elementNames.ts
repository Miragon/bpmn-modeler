import { getLabel } from "bpmn-js/lib/util/LabelUtil";

import { shownName } from "../domain/lostEdit";
import type { ShownElementNames } from "./importCarry";
import type { LiveServices } from "./surfaceCore";

interface RegisteredElement {
    readonly id: string;
    readonly businessObject?: unknown;
}

/** The name an element shows: its label as bpmn-js reads it, else a name it draws no label for, such as a process's. */
export function shownNameOf(element: RegisteredElement | undefined): string | undefined {
    if (!element) return undefined;
    return (
        shownName(getLabel(element as unknown as Parameters<typeof getLabel>[0])) ??
        shownName((element.businessObject as { name?: unknown } | undefined)?.name)
    );
}

function businessObjectIdOf(element: RegisteredElement): unknown {
    return (element.businessObject as { id?: unknown } | undefined)?.id;
}

interface ElementRegistry {
    getAll(): readonly RegisteredElement[];
    get(id: string): RegisteredElement | undefined;
}

/**
 * The names the live diagram shows. A drag holds a registry id (an external
 * label's is `<id>_label`), the label editor and the panel the business
 * object's, so both find the name.
 */
export class ElementNames implements ShownElementNames {
    constructor(private readonly services: LiveServices) {}

    snapshot(): ReadonlyMap<string, string> {
        const names = new Map<string, string>();
        for (const element of this.registry()?.getAll() ?? []) {
            const name = shownNameOf(element);
            if (name === undefined) continue;
            names.set(element.id, name);
            const businessObjectId = businessObjectIdOf(element);
            if (typeof businessObjectId === "string") names.set(businessObjectId, name);
        }
        return names;
    }

    nameOf(elementId: string): string | undefined {
        const registry = this.registry();
        if (!registry) return undefined;
        const element =
            registry.get(elementId) ??
            registry.getAll().find((candidate) => businessObjectIdOf(candidate) === elementId);
        return shownNameOf(element);
    }

    private registry(): ElementRegistry | undefined {
        return this.services.liveService<ElementRegistry>("elementRegistry");
    }
}
