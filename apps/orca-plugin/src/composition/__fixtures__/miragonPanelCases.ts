import { mountPanelChrome, type PanelChrome } from "@miragon/bpmn-modeler-editor-chrome";
import { afterEach, describe, expect, it } from "vitest";

const WHITE = "rgb(255, 255, 255)";
const BLAU = "rgb(51, 93, 229)";
const KONTUR = "rgb(143, 138, 138)";
const GRUND = { light: "rgb(249, 247, 247)", dark: "rgb(29, 29, 29)" };
const FLAECHE = { light: WHITE, dark: "rgb(40, 40, 40)" };
const FLAECHE_HOCH = { light: WHITE, dark: "rgb(47, 47, 47)" };
const LINIE = { light: "rgb(230, 226, 226)", dark: "rgb(70, 70, 70)" };
const TEXT = { light: "rgb(29, 29, 29)", dark: WHITE };
const LINK = { light: "rgb(43, 80, 212)", dark: "rgb(0, 230, 118)" };
/** `--cd-ui-linie` in the brand's high contrast. */
const LINIE_HIGH_CONTRAST = "rgb(143, 138, 138)";
const WCAG_AA_NORMAL_TEXT_CONTRAST = 4.5;

const PANEL = `
    <div class="bio-properties-panel-container">
        <div class="bio-properties-panel bio-theme-parent">
            <div class="bio-properties-panel-header">
                <div class="bio-properties-panel-header-label">Check stock</div>
            </div>
            <div class="bio-properties-panel-group">
                <input class="bio-properties-panel-input" type="text" value="Check stock" />
                <input class="bio-properties-panel-input" type="checkbox" checked />
                <div class="eid-id-actions"><button class="eid-link" type="button">ID</button></div>
            </div>
        </div>
    </div>`;

const CANVAS = `
    <div class="djs-container djs-parent bio-theme-parent" style="width: 100%; height: 100%">
        <div class="djs-minimap open"><div class="map"></div></div>
        <div class="modeler-canvas-corner" data-corner="bottom-right">
            <div class="modeler-island view-island">
                <button class="modeler-island-button" aria-expanded="true"></button>
                <span class="modeler-island-separator"></span>
                <button class="modeler-island-button zoom-out"></button>
                <button class="modeler-island-button zoom-level">100%</button>
                <button class="modeler-island-button zoom-in"></button>
                <span class="modeler-island-separator"></span>
                <button class="modeler-island-button fit-viewport-button" data-canvas-focused></button>
            </div>
        </div>
    </div>`;

const mounted: PanelChrome[] = [];

function page(theme: "light" | "dark", contrast?: "high"): PanelChrome {
    document.documentElement.setAttribute("data-bpmn-theme", theme);
    if (contrast) document.documentElement.setAttribute("data-bpmn-contrast", contrast);
    const root = document.createElement("div");
    root.style.cssText = "position: fixed; inset: 0;";
    document.body.append(root);
    const chrome = mountPanelChrome(root, {
        store: { read: () => undefined, merge: () => undefined },
        translate: (key) => key,
        onLanguageChange: () => () => undefined,
        focusCanvas: () => undefined,
        isCanvasFocused: () => false,
    });
    chrome.canvas.innerHTML = CANVAS;
    chrome.panelMount.innerHTML = PANEL;
    mounted.push(chrome);
    return chrome;
}

function variable(element: Element, name: string): string {
    const probe = document.createElement("i");
    probe.style.color = `var(${name})`;
    element.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

const style = (element: Element) => getComputedStyle(element);
const part = (chrome: PanelChrome, selector: string) =>
    chrome.dropZone.querySelector<HTMLElement>(selector)!;

function overlaps(first: Element, second: Element): boolean {
    const a = first.getBoundingClientRect();
    const b = second.getBoundingClientRect();
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** The brand's properties panel and page chrome, in whatever load order the spec file set. */
export function describeMiragonPanel(
    loadOrder: string,
    contrastRatio: (foreground: string, background: string) => number,
): void {
    afterEach(() => {
        for (const chrome of mounted.splice(0)) {
            chrome.dispose();
            chrome.dropZone.parentElement!.remove();
        }
        document.documentElement.removeAttribute("data-bpmn-theme");
        document.documentElement.removeAttribute("data-bpmn-contrast");
    });

    describe(`the Miragon properties panel, ${loadOrder}`, () => {
        it.each(["light", "dark"] as const)("draws the %s panel in the brand's roles", (theme) => {
            const chrome = page(theme);
            const panel = part(chrome, ".bio-properties-panel");
            const field = style(part(chrome, ".bio-properties-panel-input[type=text]"));

            expect({
                group: variable(panel, "--group-background-color"),
                header: variable(panel, "--header-background-color"),
                fieldGround: field.backgroundColor,
                fieldText: field.color,
                fieldEdge: field.borderTopColor,
                checked: variable(panel, "--checkbox-checked-background-color"),
                checkboxEdge: variable(panel, "--checkbox-border-color"),
                toggleOn: variable(panel, "--toggle-switch-on-background-color"),
                link: style(part(chrome, ".eid-link")).color,
                label: style(part(chrome, ".bio-properties-panel-header-label")).fontWeight,
            }).toEqual({
                group: FLAECHE[theme],
                header: FLAECHE[theme],
                fieldGround: GRUND[theme],
                fieldText: TEXT[theme],
                fieldEdge: KONTUR,
                checked: BLAU,
                checkboxEdge: KONTUR,
                toggleOn: BLAU,
                link: LINK[theme],
                label: "600",
            });
        });

        it.each(["light", "dark"] as const)(
            "lays the %s page out in the brand's roles",
            (theme) => {
                const chrome = page(theme);
                chrome.panel.setVisible(false);
                const edge = style(part(chrome, ".panel-edge-toggle"));
                chrome.panel.setVisible(true);

                expect({
                    page: style(document.body).backgroundColor,
                    panel: style(chrome.panelHost).backgroundColor,
                    panelEdge: style(chrome.panelHost).borderLeftColor,
                    headerEdge: style(part(chrome, ".panel-header")).borderBottomColor,
                    edgeButton: edge.backgroundColor,
                }).toEqual({
                    page: GRUND[theme],
                    panel: FLAECHE[theme],
                    panelEdge: LINIE[theme],
                    headerEdge: LINIE[theme],
                    edgeButton: FLAECHE_HOCH[theme],
                });
            },
        );

        it("edges the panel in the brand's high contrast line", () => {
            const chrome = page("dark", "high");

            expect(style(chrome.panelHost).borderLeftColor).toBe(LINIE_HIGH_CONTRAST);
        });

        it.each(["light", "dark"] as const)(
            "keeps the %s text on the interaction and accent fills legible",
            (theme) => {
                const panel = part(page(theme), ".bio-properties-panel");
                const pair = (text: string, fill: string) =>
                    contrastRatio(variable(panel, text), variable(panel, fill));

                expect(pair("--bio-text-on-primary", "--bio-primary")).toBeGreaterThanOrEqual(
                    WCAG_AA_NORMAL_TEXT_CONTRAST,
                );
                expect(
                    pair("--accent-badge-color", "--accent-badge-background-color"),
                ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
                expect(
                    pair(
                        "--list-entry-add-entry-label-color",
                        "--list-entry-add-entry-background-color",
                    ),
                ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
            },
        );

        it.each([true, false])(
            "keeps the edge button, the view island and the open minimap apart, the panel shown: %s",
            (shown) => {
                const chrome = page("light");
                chrome.panel.setVisible(shown);
                const edge = part(chrome, ".panel-edge-toggle");
                const island = part(chrome, ".view-island");
                const fit = part(chrome, ".fit-viewport-button");
                const map = part(chrome, ".djs-minimap");
                const dot = fit.getBoundingClientRect();

                if (!shown) {
                    expect(overlaps(edge, island)).toBe(false);
                    expect(overlaps(edge, map)).toBe(false);
                }
                expect(overlaps(island, map)).toBe(false);
                expect(document.elementFromPoint(dot.right - 2, dot.top + 2)).toBe(fit);
            },
        );

        it("takes the collapsed panel's header and fields out of the tab order", () => {
            const chrome = page("light");
            chrome.panel.setVisible(false);

            expect(style(part(chrome, ".panel-header-close")).visibility).toBe("hidden");
            expect(style(part(chrome, ".bio-properties-panel-input")).visibility).toBe("hidden");
        });
    });
}
