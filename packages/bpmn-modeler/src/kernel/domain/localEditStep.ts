import { FAILED, goneReason, quoted } from "./lossWording";

export interface Point {
    readonly x: number;
    readonly y: number;
}

export interface Bounds extends Point {
    readonly width: number;
    readonly height: number;
}

export type PropertyValue = string | number | boolean | undefined;

interface StepOf<K extends string, V> {
    readonly kind: K;
    /** The registry id; an external label's is `<id>_label`. */
    readonly elementId: string;
    readonly before: V;
    readonly after: V;
}

/**
 * One value of one element that a committed local edit set. A step is decided on
 * its own, so a peer's change to another value of the same element keeps it.
 */
export type LocalEditStep =
    | StepOf<"label", string | undefined>
    | (StepOf<"property", PropertyValue> & { readonly key: string })
    | (StepOf<"move", Point> & {
          /** An external label's owner position before the move: the label follows its owner. */
          readonly anchorBefore?: Point;
      })
    | StepOf<"resize", Bounds>
    | StepOf<"waypoints", readonly Point[]>;

export type LocalEditKind = LocalEditStep["kind"];

export type MoveStep = Extract<LocalEditStep, { kind: "move" }>;

/** A committed local edit that a re-import of an outside change dropped. */
export interface LocalEditLoss {
    readonly kind: "localEdit";
    readonly edit: LocalEditKind;
    readonly elementId: string;
    readonly key?: string;
    readonly text?: string;
    readonly reason: "gone" | "changed" | "failed";
}

/** What the re-imported diagram holds for a step's value. */
export type LiveEditValue =
    | {
          readonly kind: "found";
          readonly value: LocalEditStep["before"];
          /** The owner's position, for an external label. */
          readonly anchor?: Point;
      }
    | { readonly kind: "gone" }
    | { readonly kind: "failed" };

export type LocalEditAcrossImport =
    | { readonly kind: "apply" }
    | { readonly kind: "alreadyThere" }
    | { readonly kind: "drop"; readonly loss: LocalEditLoss };

type Value = LocalEditStep["before"];

function sameValue(a: Value, b: Value): boolean {
    if (Array.isArray(a) || Array.isArray(b)) {
        return (
            Array.isArray(a) &&
            Array.isArray(b) &&
            a.length === b.length &&
            a.every((point: Point, index) => sameValue(point, b[index] as Point))
        );
    }
    if (typeof a === "object" && typeof b === "object") {
        const keys = Object.keys(a) as (keyof Bounds)[];
        return (
            keys.length === Object.keys(b).length &&
            keys.every((key) => (a as Bounds)[key] === (b as Bounds)[key])
        );
    }
    return a === b;
}

function shifted(point: Point, by: Point): Point {
    return { x: point.x + by.x, y: point.y + by.y };
}

/** Whether the step set another value than it found. */
export function recordsChange(step: LocalEditStep): boolean {
    return !sameValue(step.before, step.after);
}

export function moveDeltaOf(step: MoveStep): Point {
    return { x: step.after.x - step.before.x, y: step.after.y - step.before.y };
}

// A label the peer carried along with its owner still has the user's offset to it.
function expectedAcross(
    step: LocalEditStep,
    live: Extract<LiveEditValue, { kind: "found" }>,
): { before: Value; after: Value } | undefined {
    if (step.kind !== "move" || step.anchorBefore === undefined) {
        return step;
    }
    if (live.anchor === undefined) {
        return undefined;
    }
    const ownerShift = {
        x: live.anchor.x - step.anchorBefore.x,
        y: live.anchor.y - step.anchorBefore.y,
    };
    return { before: shifted(step.before, ownerShift), after: shifted(step.after, ownerShift) };
}

/**
 * The peer wins on the same value: a step applies again only where the
 * re-imported diagram still holds the value the user started from. One that
 * holds the user's value already needs nothing; any other value, a removed
 * element or a failed re-import drops it with a loss.
 */
export function localEditAcrossImport(
    step: LocalEditStep,
    live: LiveEditValue,
): LocalEditAcrossImport {
    if (live.kind !== "found") {
        return dropped(step, live.kind);
    }
    const expected = expectedAcross(step, live);
    if (expected === undefined) {
        return dropped(step, "gone");
    }
    if (sameValue(live.value, expected.after)) {
        return { kind: "alreadyThere" };
    }
    return sameValue(live.value, expected.before) ? { kind: "apply" } : dropped(step, "changed");
}

function dropped(step: LocalEditStep, reason: LocalEditLoss["reason"]): LocalEditAcrossImport {
    const isText = step.kind === "label" || step.kind === "property";
    return {
        kind: "drop",
        loss: {
            kind: "localEdit",
            edit: step.kind,
            elementId: step.elementId,
            key: step.kind === "property" ? step.key : undefined,
            text: isText ? step.after?.toString() : undefined,
            reason,
        },
    };
}

const CHANGED: Record<LocalEditKind, string> = {
    label: "a peer changed that label",
    property: "a peer changed that property",
    move: "a peer changed its position",
    resize: "a peer changed its bounds",
    waypoints: "a peer changed its waypoints",
};

function editWords({ edit, elementId, key, text }: LocalEditLoss): string {
    switch (edit) {
        case "label":
            return `rename of ${elementId} to ${quoted(text ?? "")}`;
        case "property":
            return text === undefined
                ? `${key} on ${elementId}`
                : `${key} ${quoted(text)} on ${elementId}`;
        case "move":
        case "resize":
        case "waypoints":
            return `${edit} of ${elementId}`;
    }
}

/** The line a host logs for a dropped local edit. */
export function localEditWarning(loss: LocalEditLoss): string {
    const reason =
        loss.reason === "changed"
            ? CHANGED[loss.edit]
            : loss.reason === "gone"
              ? goneReason(loss.elementId)
              : FAILED;
    return `Dropped your ${editWords(loss)}: ${reason}`;
}
