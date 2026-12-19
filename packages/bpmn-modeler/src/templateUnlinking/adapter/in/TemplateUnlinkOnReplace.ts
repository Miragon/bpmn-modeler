import { getBusinessObject, is, isAny } from "bpmn-js/lib/util/ModelUtil";
import type { Engine } from "@miragon/bpmn-modeler-types/domain";

import {
    referencedElementOutcome,
    templateIdAttribute,
    unlinkedTemplateProperties,
} from "../../domain/templateUnlinking";

interface ModdleObject {
    readonly $parent?: ModdleObject;
    get(name: string): unknown;
}

interface DiagramShape {
    readonly businessObject: ModdleObject;
}

interface ReplaceContext {
    readonly oldShape: DiagramShape;
    readonly newShape: DiagramShape;
}

interface ReplaceEventBus {
    on(
        event: "commandStack.shape.replace.postExecuted",
        listener: (event: { context: ReplaceContext }) => void,
    ): void;
}

interface UnlinkModeling {
    updateProperties(element: DiagramShape, properties: Record<string, unknown>): void;
    updateModdleProperties(
        element: DiagramShape,
        moddleElement: ModdleObject,
        properties: Record<string, unknown>,
    ): void;
}

interface RootCanvas {
    getRootElement(): DiagramShape;
}

export interface TemplateUnlinkingConfig {
    readonly engine: Engine;
}

/** The event definition or task that refers to a message or signal. */
function referringObject(shape: DiagramShape): ModdleObject | undefined {
    const businessObject = getBusinessObject(shape) as ModdleObject;
    if (is(businessObject, "bpmn:Event")) {
        return (businessObject.get("eventDefinitions") as ModdleObject[] | undefined)?.[0];
    }
    return isAny(businessObject, ["bpmn:ReceiveTask", "bpmn:SendTask"])
        ? businessObject
        : undefined;
}

function referencedElementOf(shape: DiagramShape): ModdleObject | undefined {
    const referring = referringObject(shape);
    return (referring?.get("messageRef") ?? referring?.get("signalRef")) as
        ModdleObject | undefined;
}

/**
 * Unlinks a templated element from its template when it is replaced, as
 * bpmn-js-element-templates does for a template it does not know. It runs inside the replace,
 * so one undo restores the element and its link.
 */
class TemplateUnlinkOnReplace {
    static $inject = ["eventBus", "modeling", "canvas", "config.templateUnlinking"];

    constructor(
        eventBus: ReplaceEventBus,
        private readonly modeling: UnlinkModeling,
        private readonly canvas: RootCanvas,
        private readonly config: TemplateUnlinkingConfig,
    ) {
        eventBus.on("commandStack.shape.replace.postExecuted", ({ context }) => {
            this.unlink(context.oldShape, context.newShape);
        });
    }

    private unlink(oldShape: DiagramShape, newShape: DiagramShape): void {
        const { engine } = this.config;
        const idAttribute = templateIdAttribute(engine);
        if (!getBusinessObject(oldShape).get(idAttribute)) {
            return;
        }
        this.modeling.updateProperties(newShape, unlinkedTemplateProperties(engine));

        const kept = referencedElementOf(newShape);
        const referenced = new Set([kept, referencedElementOf(oldShape)]);
        for (const element of referenced) {
            if (!element) {
                continue;
            }
            const outcome = referencedElementOutcome(engine, {
                templated: Boolean(element.get(idAttribute)),
                keptByReplacement: element === kept,
            });
            if (outcome === "unlink") {
                this.modeling.updateModdleProperties(newShape, element, {
                    [idAttribute]: undefined,
                });
            } else if (outcome === "remove") {
                this.removeRootElement(element);
            }
        }
    }

    private removeRootElement(element: ModdleObject): void {
        const definitions = element.$parent;
        const rootElements = definitions?.get("rootElements") as ModdleObject[] | undefined;
        if (!definitions || !rootElements?.includes(element)) {
            return;
        }
        this.modeling.updateModdleProperties(this.canvas.getRootElement(), definitions, {
            rootElements: rootElements.filter((rootElement) => rootElement !== element),
        });
    }
}

export const TemplateUnlinkOnReplaceModule = {
    __init__: ["templateUnlinkOnReplace"],
    templateUnlinkOnReplace: ["type", TemplateUnlinkOnReplace],
};
