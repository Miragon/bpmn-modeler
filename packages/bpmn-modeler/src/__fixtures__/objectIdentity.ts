import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";

import { isDiagramElement, namedIn } from "../kernel/domain/namedElements";
import type { BpmnModelerHandle } from "../modeler/port/publicApi";
import type { AnyService } from "./peerPair";

const drawn = (modeler: BpmnModelerHandle): AnyService[] =>
    modeler.getService<ElementRegistry>("elementRegistry").getAll();

/** The elements and business objects the canvas holds now, by what they are and by id. */
export function objectsOf(modeler: BpmnModelerHandle): Map<object, string> {
    return new Map(
        drawn(modeler).flatMap((element): [object, string][] => [
            [element, `shape ${element.id}`],
            [element.businessObject, `model ${element.businessObject.id}`],
        ]),
    );
}

/**
 * The links that lead to another object than the one the canvas or the model
 * holds under that id, as `where: what`. A comparison of ids and drawings sees
 * none of them.
 */
export function strayLinks(modeler: BpmnModelerHandle): string[] {
    const registry = modeler.getService<ElementRegistry>("elementRegistry");
    const definitions = modeler.getService<AnyService>("bpmnjs").getDefinitions();
    const held = new Set<AnyService>();
    const walk = (element: AnyService): void => {
        if (held.has(element)) return;
        held.add(element);
        for (const { name, isReference, isVirtual } of element.$descriptor?.properties ?? []) {
            if (isReference || isVirtual || !Object.hasOwn(element, name)) continue;
            for (const child of [element[name]].flat()) if (child?.$type) walk(child);
        }
    };
    walk(definitions);
    const references = [...held].flatMap((element) =>
        (element.$descriptor?.properties ?? [])
            .filter(({ isReference, isVirtual }: AnyService) => isReference && !isVirtual)
            .flatMap(({ name }: AnyService) =>
                [element[name]]
                    .flat()
                    .filter((target: AnyService) => target?.$type && !held.has(target))
                    .map((target: AnyService) => `${name} of ${element.id}: ${target.id}`),
            ),
    );
    const links = drawn(modeler).flatMap((element) =>
        ["parent", "host", "source", "target", "labelTarget", "label"]
            .map((link): [string, AnyService] => [link, element[link]])
            .filter(([, other]) => other && registry.get(other.id) !== other)
            .map(([link, other]) => `${link} of ${element.id}: ${other.id}`),
    );
    return [...references, ...links];
}

/**
 * The kept steps that name an object of `before` which another one has taken
 * the place of: their undo or redo would write into nothing the canvas shows.
 */
export function stepsOnReplaced(
    modeler: BpmnModelerHandle,
    before: ReadonlyMap<object, string>,
): string[] {
    const now = objectsOf(modeler);
    const taken = new Set(now.values());
    const { _stack: actions } = modeler.getService<AnyService>("commandStack");
    return actions.flatMap(({ command, context }: AnyService) =>
        [...namedIn(context)]
            .flatMap((named) =>
                isDiagramElement(named) ? [named, (named as AnyService).businessObject] : [named],
            )
            .filter((named) => !now.has(named as object) && taken.has(before.get(named as object)!))
            .map((named) => `${command}: ${before.get(named as object)}`),
    );
}
