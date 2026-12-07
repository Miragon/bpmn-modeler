// diagram-js's popup menu and search pad over the neutral roles: the in-bundle theme sheet, in Chromium.
import "./themes.css";

import { afterEach, describe, expect, it } from "vitest";

import {
    contrastRatio,
    toSrgbChannels,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
    WCAG_NON_TEXT_CONTRAST,
} from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

type Mode = "light" | "dark" | "high-contrast";

const MODES: readonly Mode[] = ["light", "dark", "high-contrast"];
const PAGE_COLOUR = "rgb(200, 0, 0)";
const IDE_COLOUR = "rgb(1, 2, 3)";
const IDE_VARIABLES = [
    "--vscode-editor-background",
    "--vscode-editorWidget-background",
    "--vscode-input-background",
    "--vscode-editor-foreground",
    "--vscode-focusBorder",
];

const SEARCH_ICON = `<svg class="djs-popup-search-icon" viewBox="0 0 14 14"><path d="M0 0H14V14H0Z" fill="#22242A"/></svg>`;

const mountedRoots: HTMLElement[] = [];

afterEach(() => {
    mountedRoots.splice(0).forEach((root) => root.remove());
    document.documentElement.removeAttribute("style");
});

function mountCanvas(mode: Mode, markup: string, hostColorScheme = "normal"): HTMLElement {
    const themeRoot = document.createElement("div");
    themeRoot.setAttribute("data-bpmn-theme", mode === "light" ? "light" : "dark");
    if (mode === "high-contrast") {
        themeRoot.setAttribute("data-bpmn-contrast", "high");
    }
    themeRoot.style.colorScheme = hostColorScheme;
    themeRoot.style.color = PAGE_COLOUR;
    themeRoot.innerHTML = `
        <div class="bjs-container">
            <div class="djs-container djs-parent bio-theme-parent">${markup}</div>
        </div>`;
    document.body.append(themeRoot);
    mountedRoots.push(themeRoot);
    return themeRoot;
}

const mountPopup = (mode: Mode, markup: string, hostColorScheme?: string) =>
    mountCanvas(mode, `<div class="djs-popup">${markup}</div>`, hostColorScheme);

function query<T extends Element = HTMLElement>(root: Element, selector: string): T {
    const element = root.querySelector<T>(selector);
    if (!element) {
        throw new Error(`no ${selector}`);
    }
    return element;
}

function role(root: HTMLElement, name: string): string {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    query(root, ".djs-container").append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

const srgb = (colour: string) => toSrgbChannels(colour);

describe("the popup menu", () => {
    it.each(MODES)("sits on the raised surface with the instance's text in %s", (mode) => {
        const root = mountPopup(
            mode,
            `<div class="djs-popup-body"><div class="entry"><span class="djs-popup-label">Task</span></div></div>`,
        );
        const popup = query(root, ".djs-popup");

        expect(srgb(getComputedStyle(popup).backgroundColor)).toEqual(
            srgb(role(root, "--modeler-surface-raised")),
        );
        expect(getComputedStyle(query(root, ".djs-popup-label")).color).toBe(
            role(root, "--modeler-text"),
        );
        expect(getComputedStyle(popup).borderTopLeftRadius).toBe("3px");
    });

    it.each(MODES)("keeps the selected entry's label and description readable in %s", (mode) => {
        const root = mountPopup(
            mode,
            `<div class="djs-popup-body">
                <div class="entry selected">
                    <div class="djs-popup-entry-content">
                        <span class="djs-popup-label">User task</span>
                        <span class="djs-popup-entry-description">Assigned to a person</span>
                    </div>
                </div>
            </div>`,
        );
        const selectedBackground = getComputedStyle(query(root, ".entry.selected")).backgroundColor;

        for (const text of root.querySelectorAll(
            ".djs-popup-label, .djs-popup-entry-description",
        )) {
            expect(
                contrastRatio(getComputedStyle(text).color, selectedBackground),
            ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
        }
    });

    it.each(MODES)("keeps a group title readable in %s", (mode) => {
        const root = mountPopup(
            mode,
            `<div class="djs-popup-body"><div class="entry-header">Tasks</div></div>`,
        );

        expect(
            contrastRatio(
                getComputedStyle(query(root, ".entry-header")).color,
                getComputedStyle(query(root, ".djs-popup")).backgroundColor,
            ),
        ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
    });

    // The input and icon must not depend on the browser's field colours, which follow the host's color-scheme.
    describe.each(MODES)("search field in %s", (mode) => {
        it.each(["normal", "dark"])(
            "stays readable, focused or not, under a %s host color-scheme",
            (hostColorScheme) => {
                const root = mountPopup(
                    mode,
                    `<div class="djs-popup-search">${SEARCH_ICON}<input type="text" value="task" /></div>`,
                    hostColorScheme,
                );
                const searchInput = query<HTMLInputElement>(root, "input");
                const searchIcon = query(root, ".djs-popup-search-icon path");

                for (const focused of [false, true]) {
                    if (focused) {
                        searchInput.focus();
                    }
                    const fieldBackground = getComputedStyle(searchInput).backgroundColor;

                    expect(
                        contrastRatio(getComputedStyle(searchInput).color, fieldBackground),
                    ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
                    expect(
                        contrastRatio(getComputedStyle(searchIcon).fill, fieldBackground),
                    ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
                }
            },
        );
    });

    it("lets the header group's active entry keep its own colour", () => {
        const root = mountPopup(
            "dark",
            `<div class="djs-popup-header"><ul class="djs-popup-header-group">
                <li><button class="entry active">L</button></li><li><button class="entry">P</button></li>
            </ul></div>`,
        );
        const [active, idle] = root.querySelectorAll(".djs-popup-header-group button");

        expect(getComputedStyle(active).color).toBe(role(root, "--modeler-interaction"));
        expect(getComputedStyle(idle).color).toBe(role(root, "--modeler-text"));
    });

    it("lets no IDE colour reach it", () => {
        IDE_VARIABLES.forEach((name) =>
            document.documentElement.style.setProperty(name, IDE_COLOUR),
        );
        const root = mountPopup(
            "dark",
            `<div class="djs-popup-search">${SEARCH_ICON}<input type="text" value="x" /></div>
             <div class="djs-popup-body"><div class="entry">Task</div></div>`,
        );
        const colours = [".djs-popup", "input", ".entry"].flatMap((selector) => {
            const style = getComputedStyle(query(root, selector));
            return [style.color, style.backgroundColor, style.borderTopColor];
        });

        expect(colours).not.toContain(IDE_COLOUR);
    });
});

describe("the search pad", () => {
    const SEARCH_PAD = `
        <div class="djs-search-container open">
            <div class="djs-search-input">
                <svg class="djs-search-icon" viewBox="0 0 14 14"><path d="M0 0H14V14H0Z" fill="#22242A"/></svg>
                <input type="text" value="pack" />
            </div>
            <div class="djs-search-results">
                <div class="djs-search-result djs-search-result-selected">
                    <div class="djs-search-result-primary">Pack order</div>
                    <div class="djs-search-result-secondary">Task_Pack</div>
                </div>
            </div>
        </div>`;

    it.each(MODES)("keeps its result, field and icon readable in %s", (mode) => {
        const root = mountCanvas(mode, SEARCH_PAD);
        const result = query(root, ".djs-search-result");
        const rowBackground = getComputedStyle(result).backgroundColor;
        const input = query<HTMLInputElement>(root, "input");

        for (const text of root.querySelectorAll(
            ".djs-search-result-primary, .djs-search-result-secondary",
        )) {
            expect(
                contrastRatio(getComputedStyle(text).color, rowBackground),
            ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
        }
        for (const focused of [false, true]) {
            if (focused) {
                input.focus();
            }
            const fieldBackground = getComputedStyle(input).backgroundColor;
            expect(
                contrastRatio(getComputedStyle(input).color, fieldBackground),
            ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
            expect(
                contrastRatio(
                    getComputedStyle(query(root, ".djs-search-icon path")).fill,
                    fieldBackground,
                ),
            ).toBeGreaterThanOrEqual(WCAG_NON_TEXT_CONTRAST);
        }
    });

    it("rounds its frame and clips the results to it", () => {
        const style = getComputedStyle(
            query(mountCanvas("light", SEARCH_PAD), ".djs-search-container"),
        );

        expect(style.borderTopLeftRadius).toBe("3px");
        expect(style.overflow).toBe("hidden");
    });

    it("sits on the raised surface in dark", () => {
        const root = mountCanvas("dark", SEARCH_PAD);

        expect(srgb(getComputedStyle(query(root, ".djs-search-results")).backgroundColor)).toEqual(
            srgb(role(root, "--modeler-surface-raised")),
        );
    });
});

// The neutral popup, tooltip and search pad have no edge of their own; high contrast gives them one.
describe("the floating chrome under high contrast", () => {
    it.each([
        [".djs-popup", `<div class="djs-popup"></div>`],
        [
            ".djs-hover-tooltip",
            `<div class="djs-hover-tooltip djs-hover-tooltip--right">Hand</div>`,
        ],
        [".djs-search-container", `<div class="djs-search-container open"></div>`],
    ])("edges %s in the text colour", (selector, markup) => {
        const root = mountCanvas("high-contrast", markup);
        const style = getComputedStyle(query(root, selector));

        expect(style.borderTopWidth).toBe("1px");
        expect(style.borderTopColor).toBe(role(root, "--modeler-text"));
    });
});
