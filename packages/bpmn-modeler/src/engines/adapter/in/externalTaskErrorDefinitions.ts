import { getBusinessObject, is } from "bpmn-js/lib/util/ModelUtil";

import { losesErrorDefinitions } from "../../domain/externalTask";

interface ModdleObject {
    get(name: string): unknown;
}

interface DiagramElement {
    readonly businessObject: ModdleObject;
}

interface EditContext {
    readonly element: DiagramElement;
}

interface EditEventBus {
    on(events: string[], listener: (event: { context: EditContext }) => void): void;
}

interface EditModeling {
    updateModdleProperties(
        element: DiagramElement,
        moddleElement: ModdleObject,
        properties: Record<string, unknown>,
    ): void;
}

const editEvents = (phase: "preExecute" | "postExecute") => [
    `commandStack.element.updateProperties.${phase}`,
    `commandStack.element.updateModdleProperties.${phase}`,
];

function taskTypeOf(element: DiagramElement): string | undefined {
    return is(element, "camunda:ExternalCapable")
        ? (getBusinessObject(element).get("camunda:type") as string | undefined)
        : undefined;
}

/**
 * Removes a task's error definitions when an edit ends its external type. It takes the name of the
 * behaviour in camunda-bpmn-js-behaviors 1.18.0, which removes them on every edit of the task's own
 * properties that does not set the type to external.
 */
class ExternalTaskErrorDefinitionsBehavior {
    static $inject = ["eventBus", "modeling"];

    constructor(
        eventBus: EditEventBus,
        private readonly modeling: EditModeling,
    ) {
        const typesBefore = new WeakMap<EditContext, string | undefined>();
        eventBus.on(editEvents("preExecute"), ({ context }) => {
            typesBefore.set(context, taskTypeOf(context.element));
        });
        eventBus.on(editEvents("postExecute"), ({ context }) => {
            if (losesErrorDefinitions(typesBefore.get(context), taskTypeOf(context.element))) {
                this.removeErrorDefinitions(context.element);
            }
        });
    }

    private removeErrorDefinitions(element: DiagramElement): void {
        const extensionElements = getBusinessObject(element).get("extensionElements") as
            ModdleObject | undefined;
        const values = (extensionElements?.get("values") ?? []) as ModdleObject[];
        const kept = values.filter((value) => !is(value, "camunda:ErrorEventDefinition"));
        if (extensionElements && kept.length < values.length) {
            this.modeling.updateModdleProperties(element, extensionElements, { values: kept });
        }
    }
}

/** Has to come after the module of camunda-bpmn-js-behaviors: the later provider wins the name. */
export const ExternalTaskErrorDefinitionsModule = {
    deleteErrorEventDefinitionBehavior: ["type", ExternalTaskErrorDefinitionsBehavior],
};
