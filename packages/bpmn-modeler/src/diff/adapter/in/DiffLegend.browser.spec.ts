import "../../../../../../libs/modeler-browser/src/theme/modelerRoles.light.css";
import "../../../../../../libs/modeler-browser/src/theme/modelerRoles.dark.css";
import "../../../styles/diffView.css";

import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import {
    contrastRatio,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

import { DiffLegend } from "./DiffLegend";

type Mode = "light" | "dark";

const SWATCHES = ["added", "removed", "changed", "layout"] as const;

const mountedRoots: HTMLElement[] = [];

afterEach(() => {
    mountedRoots.forEach((root) => root.remove());
    mountedRoots.length = 0;
});

function mountLegend(theme?: Mode, contrast?: "high") {
    const themeRoot = document.createElement("div");
    if (theme) themeRoot.setAttribute("data-bpmn-theme", theme);
    if (contrast) themeRoot.setAttribute("data-bpmn-contrast", contrast);
    document.body.append(themeRoot);
    mountedRoots.push(themeRoot);
    new DiffLegend(themeRoot, { onPrevious: () => undefined, onNext: () => undefined }).update({
        counts: { added: 1, removed: 1, changed: 2, layoutChanged: 1 },
        position: { index: 0, total: 3 },
    });
    const chip = themeRoot.querySelector<HTMLElement>(".diff-legend")!;
    const prevButton = chip.querySelector<HTMLButtonElement>(".diff-legend__prev-btn")!;
    const nextButton = chip.querySelector<HTMLButtonElement>(".diff-legend__next-btn")!;
    const style = (selector: string) => getComputedStyle(chip.querySelector(selector)!);
    return {
        root: themeRoot,
        chip: getComputedStyle(chip),
        prev: getComputedStyle(prevButton),
        next: getComputedStyle(nextButton),
        position: style(".diff-legend__position"),
        addedSwatch: style(".diff-legend__swatch--added"),
        swatch: (kind: (typeof SWATCHES)[number]) => style(`.diff-legend__swatch--${kind}`),
        prevButton,
        nextButton,
    };
}

function role(element: HTMLElement, name: string): string {
    const probe = document.createElement("span");
    probe.style.color = `var(--modeler-${name})`;
    element.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

function sideLabel(root: HTMLElement) {
    const label = document.createElement("span");
    label.className = "diff-side-label diff-legend-theme";
    label.textContent = "Old version";
    root.append(label);
    return getComputedStyle(label);
}

/** A swatch whose colour reaches no 3:1 on the bar is set off by an edge that reaches 3:1 on both. */
function swatchIsLegible(swatch: CSSStyleDeclaration, bar: string): boolean {
    const [edge, fill] = [swatch.borderTopColor, swatch.backgroundColor];
    return (
        contrastRatio(fill, bar) >= WCAG_NON_TEXT_CONTRAST ||
        (contrastRatio(edge, bar) >= WCAG_NON_TEXT_CONTRAST &&
            contrastRatio(edge, fill) >= WCAG_NON_TEXT_CONTRAST)
    );
}

function groundOf(style: CSSStyleDeclaration, below: string): string {
    return style.backgroundColor === "rgba(0, 0, 0, 0)" ? below : style.backgroundColor;
}

async function focusByKeyboard(button: HTMLButtonElement) {
    for (let step = 0; step < 10 && document.activeElement !== button; step++) {
        await userEvent.tab();
    }
    expect(document.activeElement).toBe(button);
}

const EVERY_MODE: [Mode, "high" | undefined][] = [
    ["light", undefined],
    ["dark", undefined],
    ["light", "high"],
    ["dark", "high"],
];

describe("the published diff legend's look", () => {
    it("is a neutral bar along the top edge: the system font, unfilled icon buttons, the accent on Next", () => {
        const { root, chip, prev, next } = mountLegend("light");

        expect(chip.fontFamily).toMatch(/^ui-sans-serif, system-ui, sans-serif$/);
        expect([chip.position, chip.top, chip.left, chip.right]).toEqual([
            "absolute",
            "0px",
            "0px",
            "0px",
        ]);
        expect(chip.borderRadius).toBe("0px");
        expect(chip.borderBottomStyle).toBe("solid");
        expect(chip.boxShadow).toBe("none");
        expect(chip.backgroundColor).toBe("rgb(255, 255, 255)");
        expect(chip.color).toBe(role(root, "text"));
        expect(prev.backgroundColor).toBe("rgba(0, 0, 0, 0)");
        expect(prev.borderRadius).toBe("2px");
        expect(next.borderRadius).toBe("2px");
    });

    it("looks neutral light on a parent outside any instance root", () => {
        const outside = mountLegend();
        const light = mountLegend("light");

        expect(outside.chip.backgroundColor).toBe(light.chip.backgroundColor);
        expect(outside.chip.color).toBe(light.chip.color);
        expect(outside.chip.borderBottomColor).toBe(light.chip.borderBottomColor);
        expect(outside.addedSwatch.backgroundColor).toBe(light.addedSwatch.backgroundColor);
    });

    it("turns dark under the instance's dark theme, in the roles' surface", () => {
        const { root, chip } = mountLegend("dark");

        expect(chip.backgroundColor).toBe("rgb(30, 30, 30)");
        expect(chip.backgroundColor).toBe(role(root, "surface"));
    });

    it.each(EVERY_MODE)(
        "keeps its text, swatches and focus legible in %s (contrast %s)",
        (theme, contrast) => {
            const { root, chip, next, position, swatch } = mountLegend(theme, contrast);
            const label = sideLabel(root);

            expect(contrastRatio(chip.color, chip.backgroundColor)).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
            expect(contrastRatio(position.color, chip.backgroundColor)).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
            // High contrast leaves Next and the side label unfilled: Next sits on the bar, the label on the canvas.
            expect(
                contrastRatio(next.color, groundOf(next, chip.backgroundColor)),
            ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
            expect(
                contrastRatio(label.color, groundOf(label, role(root, "canvas"))),
            ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
            for (const kind of SWATCHES) {
                expect(swatchIsLegible(swatch(kind), chip.backgroundColor), kind).toBe(true);
            }
            expect(contrastRatio(role(root, "focus"), chip.backgroundColor)).toBeGreaterThanOrEqual(
                WCAG_NON_TEXT_CONTRAST,
            );
        },
    );

    it.each(["light", "dark"] as const)(
        "drops the fills and the shadow in high contrast, %s",
        (theme) => {
            const { chip, next } = mountLegend(theme, "high");

            expect(chip.boxShadow).toBe("none");
            expect(next.backgroundColor).toBe("rgba(0, 0, 0, 0)");
            expect(next.color).toBe(chip.color);
        },
    );

    it("keeps the keyboard focus ring on a button the pointer rests on", async () => {
        const { next, nextButton } = mountLegend("light");

        await focusByKeyboard(nextButton);
        await userEvent.hover(nextButton);

        expect(next.outlineStyle).toBe("solid");
        expect(next.outlineOffset).toBe("2px");
    });

    it("shows no hover outline outside high contrast", async () => {
        const { prev, prevButton } = mountLegend("light");

        await userEvent.hover(prevButton);

        expect(prev.outlineStyle).toBe("none");
    });

    it.each(["prev", "next"] as const)(
        "outlines the hovered %s button, dashed and unfilled, in high contrast",
        async (which) => {
            const legend = mountLegend("dark", "high");
            const button = which === "prev" ? legend.prevButton : legend.nextButton;
            const style = which === "prev" ? legend.prev : legend.next;

            await userEvent.hover(button);

            expect(style.outlineStyle).toBe("dashed");
            expect(style.outlineColor).toBe(role(legend.root, "outline"));
            expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
        },
    );

    it("keeps the focus ring over the hover outline in high contrast", async () => {
        const { next, nextButton } = mountLegend("dark", "high");

        await focusByKeyboard(nextButton);
        await userEvent.hover(nextButton);

        expect(next.outlineStyle).toBe("solid");
    });
});
