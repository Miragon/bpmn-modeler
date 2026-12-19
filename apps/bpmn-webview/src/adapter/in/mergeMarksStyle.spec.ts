import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { MERGE_MARKER_CLASSES, type MergeMarker } from "@miragon/bpmn-modeler-types";

import { FLOW_BADGE_RADIUS } from "../../domain/mergeFlowBadgePlace";

// Not `new URL("./…", import.meta.url)`: Vite turns that into a served asset URL.
const here = dirname(fileURLToPath(import.meta.url));
const read = (path: string) =>
    readFileSync(join(here, path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const sheet = read("mergeMarks.css");
const darkPaint = read("../../../../../packages/bpmn-modeler/src/styles/dark-theme/diagram-js.css");

/** The comma-separated selectors of every rule in `css`. */
function selectorsOf(css: string): string[] {
    return [...css.matchAll(/([^{}]+)\{[^}]*\}/g)].flatMap(([, list]) =>
        list!.split(/,(?![^(]*\))/).map((part) => part.replace(/\s+/g, " ").trim()),
    );
}

/** The parts of the selector between balanced parentheses after `start`, split at top-level commas. */
function argumentsAt(selector: string, start: number): { args: string[]; end: number } {
    let depth = 0;
    let end = start;
    for (; end < selector.length; end++) {
        if (selector[end] === "(") depth++;
        if (selector[end] === ")" && --depth === 0) break;
    }
    return { args: selector.slice(start + 1, end).split(/,(?![^(]*\))/), end };
}

/** CSS specificity as one comparable number: ids, then classes/attributes/pseudo-classes, then types. */
function specificity(selector: string): number {
    let score = 0;
    for (let index = 0; index < selector.length; index++) {
        const rest = selector.slice(index);
        const pseudo = /^:(where|is|not)\(/.exec(rest);
        if (pseudo) {
            const { args, end } = argumentsAt(selector, index + pseudo[0].length - 1);
            if (pseudo[1] !== "where") score += Math.max(...args.map(specificity));
            index = end;
        } else if (rest.startsWith("[")) {
            score += 1_000;
            index = selector.indexOf("]", index);
        } else if (/^[.:][\w-]/.test(rest) && !rest.startsWith("::")) {
            score += 1_000;
            index += /^[.:][\w-]+(\([^)]*\))?/.exec(rest)![0].length - 1;
        } else if (rest.startsWith("#")) {
            score += 1_000_000;
        } else if (/^[a-z]/i.test(rest) && !/[\w-]/.test(selector[index - 1] ?? "")) {
            score += 1;
        }
    }
    return score;
}

/** The declarations of every rule whose selector names `selectorPart`. */
function declarationsFor(selectorPart: string, dark: boolean): string {
    return [...sheet.matchAll(/([^{}]+)\{([^}]*)\}/g)]
        .filter(([, selector]) =>
            selector
                .split(",")
                .some(
                    (part) =>
                        part.includes(selectorPart) &&
                        part.includes('[data-bpmn-theme="dark"] ') === dark,
                ),
        )
        .map(([, , body]) => body)
        .join("\n");
}

// A cue no colour carries: a heavier line, a hatch or dashes.
const NON_COLOUR_CUE: Record<MergeMarker, RegExp> = {
    takenFromThisSide: /stroke-width:\s*3px/,
    takenFromOtherSide: /fill:\s*url\(#merge-hatch\)/,
    conflict: /stroke-dasharray:\s*8 4/,
};

describe("mergeMarks.css", () => {
    it.each(Object.entries(MERGE_MARKER_CLASSES) as [MergeMarker, string][])(
        "gives %s a cue that is no colour and a dark rule that outranks the dark default paint",
        (marker, markerClass) => {
            expect(declarationsFor(`.djs-shape.${markerClass}`, false)).toMatch(
                NON_COLOUR_CUE[marker],
            );
            expect(declarationsFor(`.djs-shape.${markerClass}`, true)).toMatch(
                /stroke:\s*var\(--modeler-[\w-]+\) !important/,
            );
            expect(declarationsFor(`.djs-connection.${markerClass}`, true)).toMatch(
                /stroke:\s*var\(--modeler-[\w-]+\) !important/,
            );
        },
    );

    // The dark sheet recolours bpmn-js's default fill and stroke by value with `!important`.
    it("outranks the dark default paint of a shape or flow with every dark marker rule", () => {
        const paint = selectorsOf(darkPaint).filter(
            (selector) =>
                /\.djs-(shape|connection)/.test(selector) &&
                /\[style\*="(fill: white|stroke: rgb\(34, 36, 42\))"\]/.test(selector),
        );
        const markers = [sheet, read("mergeOutcomeCard.css")]
            .flatMap(selectorsOf)
            .filter((selector) =>
                /^\[data-bpmn-theme="dark"\] \.djs-(shape|connection)\.merge-/.test(selector),
            );
        const strongestPaint = Math.max(...paint.map(specificity));

        expect(paint.length).toBeGreaterThan(0);
        expect(markers.length).toBeGreaterThan(0);
        for (const marker of markers)
            expect(specificity(marker), marker).toBeGreaterThan(strongestPaint);
    });

    it("keeps the hatch and the weave on a dark shape, over the dark default fill", () => {
        expect(declarationsFor(".djs-shape.merge-taken-from-other-side", true)).toMatch(
            /fill:\s*url\(#merge-hatch\) !important/,
        );
        expect(declarationsFor(".djs-shape.merge-merged-by-hand", true)).toMatch(
            /fill:\s*url\(#merge-weave\) !important/,
        );
    });

    it("gives a version merged by hand a cue that is no colour, a weave, and the neutral ink of the user's picks", () => {
        const shape = ".djs-shape.merge-merged-by-hand";
        const flow = ".djs-connection.merge-merged-by-hand";
        // The badge reads a role, which follows the mode: one rule serves both.
        const ink = declarationsFor(".merge-pick-badge--kept-here", false).match(
            /background:\s*(var\(--modeler-[\w-]+\))/,
        )?.[1];

        expect(ink).toBeDefined();
        expect(declarationsFor(".merge-pick-badge--kept-here", true)).toBe("");
        expect(declarationsFor(shape, false)).toMatch(/fill:\s*url\(#merge-weave\)/);
        expect(declarationsFor(flow, false)).toMatch(/stroke-dasharray:\s*10 3 2 3/);
        for (const dark of [false, true]) {
            expect(declarationsFor(shape, dark)).toContain(`stroke: ${ink}`);
            expect(declarationsFor(flow, dark)).toContain(`stroke: ${ink}`);
        }
    });

    it("keeps the weave behind the label with a halo of its ground, in both themes", () => {
        const label = ".djs-shape.merge-merged-by-hand .djs-visual text";
        const ground = declarationsFor(".merge-weave__ground", false).match(
            /fill:\s*(var\(--modeler-[\w-]+\))/,
        )?.[1];

        expect(ground).toBeDefined();
        expect(declarationsFor(label, false)).toMatch(/paint-order:\s*stroke/);
        expect(declarationsFor(label, false)).toContain(`stroke: ${ground}`);
        // Dark draws the weave on a transparent ground: behind the label is the shape's plot fill.
        expect(declarationsFor(label, true)).toMatch(/stroke:\s*var\(--modeler-plot\)/);
        expect(declarationsFor(".merge-weave__ground", true)).toMatch(/fill:\s*transparent/);
    });

    it("draws the conflict badge from roles, so one rule serves both themes", () => {
        expect(declarationsFor(".merge-conflict-badge", false)).toMatch(
            /background:\s*var\(--modeler-danger\)/,
        );
        expect(declarationsFor(".merge-conflict-badge", true)).toBe("");
    });

    it("tells a pick kept here from one replaced here by fill, not only colour", () => {
        const fill = (badge: string) =>
            declarationsFor(badge, false).match(/background:\s*(var\([^)]+\))/)?.[1];

        expect(fill(".merge-pick-badge--kept-here")).toBeDefined();
        expect(fill(".merge-pick-badge--kept-here")).not.toBe(
            fill(".merge-pick-badge--replaced-here"),
        );
        expect(declarationsFor(".merge-pick-badge--with-contents::after", false)).toMatch(
            /border:/,
        );
    });

    it("sets a badge merged by hand apart by a pen and a word, in both themes, not by colour alone", () => {
        expect(declarationsFor(".merge-pick-badge__pen", false)).toMatch(/stroke:\s*currentColor/);
        expect(declarationsFor(".merge-pick-badge__by-hand", false)).toMatch(
            /font-style:\s*italic/,
        );
        expect(declarationsFor(".merge-pick-badge--by-hand", false)).toMatch(
            /border-style:\s*dashed/,
        );
    });

    it("keeps the hatch behind the label with a halo of its ground, in both themes", () => {
        const label = ".djs-shape.merge-taken-from-other-side .djs-visual text";
        const ground = declarationsFor(".merge-hatch__ground", false).match(
            /fill:\s*(var\(--modeler-[\w-]+\))/,
        )?.[1];

        expect(ground).toBeDefined();
        expect(declarationsFor(label, false)).toMatch(/paint-order:\s*stroke/);
        expect(declarationsFor(label, false)).toContain(`stroke: ${ground}`);
        expect(declarationsFor(label, true)).toMatch(/stroke:\s*var\(--modeler-plot\)/);
    });

    it("lets the pointer through the badges' overlay boxes to the shapes below", () => {
        for (const overlay of [".djs-overlay-merge-pick", ".djs-overlay-merge-conflict-badge"]) {
            expect(declarationsFor(overlay, false)).toMatch(/pointer-events:\s*none/);
        }
    });

    it("lifts a shape's badge above its anchor, off the shape's type icon", () => {
        expect(declarationsFor(".merge-pick-badge--on-shape", false)).toMatch(
            /transform:\s*translateY\(-100%\)/,
        );
    });

    it("centres a flow's check on its anchor, as round as the clearance flowBadgePlace keeps", () => {
        const onFlow = declarationsFor(".merge-pick-badge--on-flow", false);

        expect(onFlow).toMatch(/transform:\s*translate\(-50%,\s*-50%\)/);
        expect(onFlow).toMatch(new RegExp(`(^|[^-])width:\\s*${FLOW_BADGE_RADIUS * 2}px`));
        expect(onFlow).toMatch(new RegExp(`(^|[^-])height:\\s*${FLOW_BADGE_RADIUS * 2}px`));
    });

    it("outlines a pick's consequence dotted, a cue no theme changes", () => {
        expect(declarationsFor(".djs-shape.merge-consequence", false)).toMatch(
            /stroke-dasharray:\s*2 3/,
        );
    });
});
