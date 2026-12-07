// The Miragon look of the diff and merge views through the roles alone. The diff and merge sheets load
// before the theme sheet, the order in which a tie in specificity with the dark default paint would hide
// them. The merge sheets are the BPMN webview's; Orca loads the theme the webview does, so this is where
// the brand meets them in Chromium.
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "../../../bpmn-webview/src/adapter/in/mergeMarks.css";
import "../../../bpmn-webview/src/adapter/in/mergeOutcomeCard.css";
import "../../../../packages/bpmn-modeler/src/styles/diff.css";
import "../../../../packages/dmn-modeler/src/styles/diff.css";
import "../../../../packages/bpmn-modeler/src/styles/themesWithoutElementTemplates.css";

import { afterEach, describe, expect, it } from "vitest";

import {
    contrastRatio,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";
import { DiffLegend } from "../../../../packages/bpmn-modeler/src/diff/adapter/in/DiffLegend";

type Mode = "light" | "dark";

const INK = { light: "rgb(29, 29, 29)", dark: "rgb(255, 255, 255)" };
const SUCCESS = "rgb(0, 230, 118)";
const WARNING = "rgb(255, 176, 0)";
const DANGER = { light: "rgb(205, 24, 57)", dark: "rgb(251, 109, 115)" };
const INFO = { light: "rgb(51, 93, 229)", dark: "rgb(107, 138, 255)" };

// Today's literals, which the brand's status roles reproduce.
const DIFF_LOOK: Record<string, { stroke: Record<Mode, string>; fill: string }> = {
    "diff-added": { stroke: { light: INK.light, dark: SUCCESS }, fill: "rgb(218, 251, 235)" },
    "diff-removed": { stroke: DANGER, fill: "rgb(251, 238, 240)" },
    "diff-changed": { stroke: INFO, fill: "rgb(238, 241, 253)" },
    "diff-layout-changed": {
        stroke: { light: INK.light, dark: WARNING },
        fill: "rgb(255, 241, 210)",
    },
};
const MERGE_DARK_STROKE: Record<string, string> = {
    "merge-taken-from-this-side": SUCCESS,
    "merge-taken-from-other-side": INFO.dark,
    "merge-conflict": DANGER.dark,
    "merge-merged-by-hand": INK.dark,
};

const mounted: HTMLElement[] = [];

afterEach(() => mounted.splice(0).forEach((node) => node.remove()));

function mount(attributes: Record<string, string>, markup: string): HTMLElement {
    const root = document.createElement("div");
    for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
    root.innerHTML = markup;
    document.body.append(root);
    mounted.push(root);
    return root;
}

/** A shape and a flow per marker, in bpmn-js's default paint, which the dark sheet recolours by value. */
function canvas(mode: Mode, markers: string[]) {
    const elements = markers
        .map(
            (marker) => `
            <g class="djs-element djs-shape ${marker}" data-part="shape ${marker}"><g class="djs-visual">
                <rect style="stroke: rgb(34, 36, 42); stroke-width: 2px; fill: white"></rect>
            </g></g>
            <g class="djs-element djs-connection ${marker}" data-part="flow ${marker}"><g class="djs-visual">
                <path style="fill: none; stroke-width: 2px; stroke: rgb(34, 36, 42)"></path>
            </g></g>`,
        )
        .join("");
    const root = mount(
        { "data-bpmn-theme": mode },
        `<div class="bjs-container"><div class="djs-container djs-parent">
            <svg width="400" height="200">${elements}</svg>
        </div></div>`,
    );
    const paint = (part: string) =>
        getComputedStyle(root.querySelector(`[data-part="${part}"] .djs-visual > *`)!);
    return {
        shape: (marker: string) => paint(`shape ${marker}`),
        flow: (marker: string) => paint(`flow ${marker}`),
        glow: (marker: string) =>
            getComputedStyle(root.querySelector(`[data-part="shape ${marker}"] .djs-visual`)!)
                .filter,
    };
}

describe("the Miragon diff look", () => {
    it.each(["light", "dark"] as const)(
        "strokes the diff markers in the cd status colours, %s",
        (mode) => {
            const { shape, flow } = canvas(mode, Object.keys(DIFF_LOOK));

            for (const [marker, look] of Object.entries(DIFF_LOOK)) {
                expect(shape(marker).stroke, marker).toBe(look.stroke[mode]);
                expect(flow(marker).stroke, marker).toBe(look.stroke[mode]);
            }
        },
    );

    it("tints the light diff markers in the cd soft status colours", () => {
        const { shape } = canvas("light", Object.keys(DIFF_LOOK));

        for (const [marker, look] of Object.entries(DIFF_LOOK)) {
            expect(shape(marker).fill, marker).toBe(look.fill);
        }
    });

    it.each(["light", "dark"] as const)(
        "lets the current change glow in the interaction blue, %s",
        (mode) => {
            expect(canvas(mode, ["diff-selected"]).glow("diff-selected")).toContain(INFO[mode]);
        },
    );

    it.each(["light", "dark"] as const)("gives the DMN diff the same palette, %s", (mode) => {
        const pane = mount({ "data-dmn-theme": mode, "class": "dmn-diff" }, "");
        const resolved = (status: string) => {
            pane.style.color = `var(--dmn-diff-${status})`;
            return getComputedStyle(pane).color;
        };

        expect([
            resolved("added"),
            resolved("removed"),
            resolved("changed"),
            resolved("moved"),
        ]).toEqual([SUCCESS, DANGER[mode], INFO[mode], WARNING]);
    });

    it("sets the legend in Geist with the blue primary action and the status swatches", () => {
        const root = mount({ "data-bpmn-theme": "light" }, "");
        new DiffLegend(root, { onPrevious: () => undefined, onNext: () => undefined }).update({
            counts: { added: 1, removed: 1, changed: 1, layoutChanged: 1 },
        });
        const style = (selector: string) => getComputedStyle(root.querySelector(selector)!);

        expect(style(".diff-legend").fontFamily).toMatch(/^"Geist Variable"/);
        expect(style(".diff-legend__next-btn").borderRadius).toBe("6px");
        expect(
            ["added", "removed", "changed", "layout"].map(
                (kind) => style(`.diff-legend__swatch--${kind}`).backgroundColor,
            ),
        ).toEqual([SUCCESS, DANGER.light, INFO.light, WARNING]);
    });

    // Green and amber reach no 3:1 on a light bar: their edge then has to reach it on the bar and the fill.
    it.each(["light", "dark"] as const)("keeps every swatch legible on the bar, %s", (mode) => {
        const root = mount({ "data-bpmn-theme": mode }, "");
        new DiffLegend(root, { onPrevious: () => undefined, onNext: () => undefined }).update({
            counts: { added: 1, removed: 1, changed: 1, layoutChanged: 1 },
        });
        const bar = getComputedStyle(root.querySelector(".diff-legend")!).backgroundColor;

        for (const kind of ["added", "removed", "changed", "layout"]) {
            const swatch = getComputedStyle(root.querySelector(`.diff-legend__swatch--${kind}`)!);
            const [edge, fill] = [swatch.borderTopColor, swatch.backgroundColor];
            const legible =
                contrastRatio(fill, bar) >= WCAG_NON_TEXT_CONTRAST ||
                (contrastRatio(edge, bar) >= WCAG_NON_TEXT_CONTRAST &&
                    contrastRatio(edge, fill) >= WCAG_NON_TEXT_CONTRAST);

            expect(legible, kind).toBe(true);
        }
    });
});

describe("the Miragon merge look", () => {
    it("puts each merge marker's colour on its stroke in dark, over the dark default paint", () => {
        const { shape, flow } = canvas("dark", Object.keys(MERGE_DARK_STROKE));

        for (const [marker, stroke] of Object.entries(MERGE_DARK_STROKE)) {
            expect(shape(marker).stroke, marker).toBe(stroke);
            expect(flow(marker).stroke, marker).toBe(stroke);
        }
    });

    it.each(["light", "dark"] as const)(
        "fills a shape taken from the other side with the hatch and one merged by hand with the weave, %s",
        (mode) => {
            const { shape } = canvas(mode, ["merge-taken-from-other-side", "merge-merged-by-hand"]);

            expect(shape("merge-taken-from-other-side").fill).toBe('url("#merge-hatch")');
            expect(shape("merge-merged-by-hand").fill).toBe('url("#merge-weave")');
        },
    );

    it.each(["light", "dark"] as const)("marks a blocker over a this-side marker, %s", (mode) => {
        const blocked = "merge-taken-from-this-side merge-blocker";
        const { shape, flow } = canvas(mode, [blocked]);

        expect(shape(blocked).stroke).toBe(DANGER[mode]);
        expect(shape(blocked).strokeWidth).toBe("3px");
        expect(shape(blocked).strokeDasharray).toBe("none");
        expect(flow(blocked).stroke).toBe(DANGER[mode]);
    });
});
