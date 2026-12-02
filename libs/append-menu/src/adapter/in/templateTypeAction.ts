/**
 * Places an element-template element as a specific BPMN type chosen from the
 * template's `appliesTo` list.
 *
 * The upstream template action bakes in `elementType.value || appliesTo[0]`, so
 * a multi-type template always yields the first type. Cloning the template with
 * `elementType` set to the chosen type makes `elementTemplates.createElement`
 * produce that type with the template bound, then places it exactly as the
 * upstream append/create providers do.
 *
 * Requires @miragon/create-append-c7 >= 1.0.1 — earlier versions ran C7's
 * `changeTemplate` on the still-detached shape, where `elementType` triggered
 * a `bpmnReplace` that crashed in the ordering provider.
 */
import type { ElementTemplateView } from "@miragon/bpmn-modeler-types/domain";

export interface TemplateTypeActionServices {
    elementTemplates: {
        createElement(template: ElementTemplateView, options?: { presetId?: string }): unknown;
    };
    autoPlace?: { append(source: unknown, element: unknown): void };
    create: { start(event: Event, element: unknown, context?: { source?: unknown }): void };
    mouse?: { getLastMoveEvent(): Event };
}

export interface TemplateTypeActionContext {
    providerId: "bpmn-append" | "bpmn-create";
    target: unknown;
}

// An `elementType` fixes the created type (and its event definition), so only templates
// without one leave the type to pick from `appliesTo`.
export function offersTypePick(template: ElementTemplateView | undefined): boolean {
    return !!template && !template.elementType && template.appliesTo.length > 1;
}

// `bpmn:BoundaryEvent` cannot be auto-placed (it must attach to a host), so it
// always falls through to interactive `create.start`, matching upstream's
// `canAutoPlaceElement`.
const NON_AUTO_PLACEABLE = new Set(["bpmn:BoundaryEvent"]);

export function executeTemplateTypeAction(
    services: TemplateTypeActionServices,
    context: TemplateTypeActionContext,
    template: ElementTemplateView,
    bpmnType: string,
    event: Event,
    presetId: string | undefined,
): void {
    const { elementTemplates, autoPlace, create, mouse } = services;
    const { providerId, target } = context;

    const typed: ElementTemplateView = { ...template, elementType: { value: bpmnType } };
    const newElement = elementTemplates.createElement(typed, { presetId });

    if (providerId === "bpmn-append" && autoPlace && !NON_AUTO_PLACEABLE.has(bpmnType)) {
        autoPlace.append(target, newElement);
        return;
    }

    const startEvent =
        event instanceof KeyboardEvent ? (mouse?.getLastMoveEvent() ?? event) : event;

    create.start(
        startEvent,
        newElement,
        providerId === "bpmn-append" ? { source: target } : undefined,
    );
}
