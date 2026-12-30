import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";
import type { OwnEditTexts } from "@miragon/bpmn-modeler-types/domain";

import { differingElements, type OutsideChange } from "./outsideChange";

/** The parsed {@link OwnEditTexts}. */
export type OwnEdits = Readonly<Record<keyof OwnEditTexts, ModdleElement>>;

/**
 * `change` without the elements that differ from the canvas only by our own
 * edits: we edited them, and `incoming` has them as our own text has.
 */
export function withoutOwnEdits(
    change: OutsideChange,
    incoming: ModdleElement,
    ownEdits: readonly OwnEdits[],
): OutsideChange {
    const own = new Set<string>();
    for (const { shown, expected } of ownEdits) {
        const others = differingElements(expected, incoming);
        for (const id of differingElements(shown, expected)) if (!others.has(id)) own.add(id);
    }
    const isOutside = (id: string): boolean => !own.has(id);
    return {
        created: change.created.filter(isOutside),
        changed: change.changed.filter(isOutside),
        removed: change.removed.filter(({ id }) => isOutside(id)),
    };
}
