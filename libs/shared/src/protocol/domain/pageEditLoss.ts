import {
    FIXED_LOSS_REASONS,
    LOST_INPUT_EDITS,
    LOST_INPUT_REASONS,
    type PageEditLoss,
} from "@miragon/bpmn-modeler-types/domain";

const FIXED_LOSS_EDITS = Object.keys(FIXED_LOSS_REASONS) as (keyof typeof FIXED_LOSS_REASONS)[];

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
    return (values as readonly unknown[]).includes(value);
}

/** A loss read from a page's message, which crossed a JSON channel; `undefined` when it is none. */
export function readPageEditLoss(value: unknown): PageEditLoss | undefined {
    if (typeof value !== "object" || value === null) {
        return undefined;
    }
    const { edit, reason, elementId, elementName, text } = value as Record<string, unknown>;
    const detail = {
        ...(typeof elementId === "string" && { elementId }),
        ...(typeof elementName === "string" && { elementName }),
        ...(typeof text === "string" && { text }),
    };
    if (isOneOf(FIXED_LOSS_EDITS, edit) && FIXED_LOSS_REASONS[edit] === reason) {
        return { edit, reason, ...detail } as PageEditLoss;
    }
    if (isOneOf(LOST_INPUT_EDITS, edit) && isOneOf(LOST_INPUT_REASONS, reason)) {
        return { edit, reason, ...detail };
    }
    return undefined;
}
