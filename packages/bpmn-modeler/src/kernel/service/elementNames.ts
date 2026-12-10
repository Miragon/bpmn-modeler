import { shownElementName } from "../domain/lostEdit";
import type { ShownElementNames } from "./importCarry";
import type { LiveServices } from "./surfaceCore";

interface RegisteredElement {
    readonly id: string;
    readonly businessObject?: { readonly id?: unknown };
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
            const name = shownElementName(element.businessObject);
            if (name === undefined) continue;
            names.set(element.id, name);
            const businessObjectId = element.businessObject?.id;
            if (typeof businessObjectId === "string") names.set(businessObjectId, name);
        }
        return names;
    }

    nameOf(elementId: string): string | undefined {
        const registry = this.registry();
        if (!registry) return undefined;
        const element =
            registry.get(elementId) ??
            registry.getAll().find((candidate) => candidate.businessObject?.id === elementId);
        return shownElementName(element?.businessObject);
    }

    private registry(): ElementRegistry | undefined {
        return this.services.liveService<ElementRegistry>("elementRegistry");
    }
}
