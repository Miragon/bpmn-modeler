// design-iq#522 mechanism B: VS Code's save fails on a file over 192 KiB after
// designIQ replaced a large middle of it in one edit. designIQ's pull replaces
// the changed middle between the first and the last difference, so one change
// near the top and one near the bottom make that middle nearly the whole file.

export interface ChangedMiddle {
    readonly start: number;
    readonly endPrev: number;
    readonly endNext: number;
}

/** designIQ's `diffRegion`: the span between the common prefix and the common suffix. */
export function changedMiddle(prev: string, next: string): ChangedMiddle {
    const shorter = Math.min(prev.length, next.length);
    let start = 0;
    while (start < shorter && prev[start] === next[start]) start++;
    let suffix = 0;
    while (
        suffix < shorter - start &&
        prev[prev.length - 1 - suffix] === next[next.length - 1 - suffix]
    ) {
        suffix++;
    }
    return { start, endPrev: prev.length - suffix, endNext: next.length - suffix };
}

export function firstNamedIdIn(text: string): string | null {
    return /<bpmn:\w+ id="([^"]+)" name="/.exec(text)?.[1] ?? null;
}

export interface SpanningChange {
    readonly text: string;
    readonly elementId: string;
    readonly name: string;
}

/** Renames the first named element (ASCII, its length cycling) and moves the last waypoint by one unit, back and forth. */
export function spanningAsciiChange(text: string, tryIndex: number): SpanningChange {
    const elementId = firstNamedIdIn(text);
    if (elementId === null) throw new Error("the text names no element");
    const name = `Large ${tryIndex} ${"x".repeat((tryIndex % 5) + 1)}`;
    const renamed = text.replace(
        new RegExp(`(<bpmn:\\w+ id="${elementId}" name=")[^"]*(")`),
        (_whole, head: string, tail: string) => head + name + tail,
    );
    const waypoints = [...renamed.matchAll(/<di:waypoint x="[^"]*" y="(\d+)"/g)];
    const last = waypoints.at(-1);
    if (last?.index === undefined) throw new Error("the text has no waypoint");
    const y = Number(last[1]);
    const moved = String(y % 2 === 0 ? y + 1 : y - 1);
    const yAt = last.index + last[0].length - 1 - last[1].length;
    return {
        text: renamed.slice(0, yAt) + moved + renamed.slice(yAt + last[1].length),
        elementId,
        name,
    };
}
