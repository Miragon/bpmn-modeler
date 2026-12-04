import { afterEach, describe, expect, it } from "vitest";

/** WCAG AA for normal text; the contrast helper comes from the spec, outside this workspace. */
const WCAG_AA_NORMAL_TEXT_CONTRAST = 4.5;

const GRUND = { light: "rgb(249, 247, 247)", dark: "rgb(29, 29, 29)" };
const LINK = { light: "rgb(43, 80, 212)", dark: "rgb(0, 230, 118)" };
const INTERACTION = { light: "rgb(51, 93, 229)", dark: "rgb(107, 138, 255)" };

const mounted: HTMLElement[] = [];

function instance(attributes: Record<string, string>) {
    const root = document.createElement("div");
    for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
    root.innerHTML = `
        <div class="bjs-container bio-theme-parent">
            <div class="djs-container djs-parent bio-theme-parent">
                <svg width="200" height="100">
                    <g class="djs-shape drop-not-ok"><g class="djs-visual">
                        <rect style="fill: white; stroke: rgb(34, 36, 42)"></rect>
                    </g></g>
                </svg>
                <div class="djs-overlay"><div class="transaction-boundary"></div></div>
                <div class="djs-tooltip-error">Not allowed</div>
            </div>
        </div>`;
    document.body.append(root);
    mounted.push(root);
    return root.querySelector<HTMLElement>(".djs-container")!;
}

function variable(element: HTMLElement, name: string): string {
    const probe = document.createElement("i");
    probe.style.color = `var(${name})`;
    element.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

/** The brand's canvas acceptance values from `cd-canvas.css`, in whatever load order the spec file set. */
export function describeMiragonCanvas(
    loadOrder: string,
    contrastRatio: (foreground: string, background: string) => number,
): void {
    afterEach(() => mounted.splice(0).forEach((root) => root.remove()));

    describe(`the Miragon canvas, ${loadOrder}`, () => {
        it.each(["light", "dark"] as const)("draws the %s canvas in the brand's roles", (theme) => {
            const canvas = instance({ "data-bpmn-theme": theme });
            const mark = canvas.querySelector<HTMLElement>(".transaction-boundary")!;

            expect([
                variable(canvas, "--canvas-fill-color"),
                getComputedStyle(canvas).backgroundColor,
                variable(canvas, "--breadcrumbs-item-color"),
                variable(canvas, "--element-selected-outline-stroke-color"),
                getComputedStyle(mark).backgroundColor,
            ]).toEqual([
                GRUND[theme],
                GRUND[theme],
                LINK[theme],
                INTERACTION[theme],
                INTERACTION[theme],
            ]);
        });

        it("draws the brand's handles and lasso in dark", () => {
            const canvas = instance({ "data-bpmn-theme": "dark" });

            expect(variable(canvas, "--lasso-fill-color")).toBe("rgba(0, 0, 0, 0)");
            expect(variable(canvas, "--resizer-fill-color")).toBe(GRUND.dark);
            expect(variable(canvas, "--resizer-stroke-color")).toBe(INTERACTION.dark);
        });

        it("edges a target that refuses a drop with a dashed danger line", () => {
            const canvas = instance({ "data-bpmn-theme": "light" });
            const target = getComputedStyle(canvas.querySelector(".drop-not-ok rect")!);

            expect(target.strokeDasharray).toMatch(/^6(px)?,? 4(px)?$/);
            expect(target.stroke).toBe(variable(canvas, "--tooltip-error-border-color"));
        });

        it.each(["light", "dark"] as const)(
            "shows the %s error tooltip opaque and legible",
            (theme) => {
                const canvas = instance({ "data-bpmn-theme": theme });
                const tooltip = getComputedStyle(canvas.querySelector(".djs-tooltip-error")!);

                expect(tooltip.opacity).toBe("1");
                expect(
                    contrastRatio(tooltip.color, tooltip.backgroundColor),
                ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
            },
        );

        it("raises the breadcrumbs border for high contrast", () => {
            const canvas = instance({ "data-bpmn-theme": "dark", "data-bpmn-contrast": "high" });

            expect(variable(canvas, "--breadcrumbs-border-color")).toBe("rgb(143, 138, 138)");
        });

        it("paints a DRD canvas in the brand's ground", () => {
            const canvas = instance({ "data-dmn-theme": "dark" });

            expect(getComputedStyle(canvas).backgroundColor).toBe(GRUND.dark);
        });
    });
}
