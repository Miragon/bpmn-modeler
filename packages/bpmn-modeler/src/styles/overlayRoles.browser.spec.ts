// The append menu and the element template chooser over the neutral roles, in Chromium.
import "./themes.css";
import "../../../../libs/append-menu/src/append-menu.css";
import "../../../../libs/element-template-chooser/src/chooser.css";

import { afterEach, describe, expect, it } from "vitest";

import {
    contrastRatio,
    toSrgbChannels,
    WCAG_AA_NORMAL_TEXT_CONTRAST,
} from "../../../../libs/modeler-browser/src/theme/__fixtures__/contrast";

type Mode = "light" | "dark" | "high-contrast";

const MODES: readonly Mode[] = ["light", "dark", "high-contrast"];
const IDE_COLOUR = "rgb(1, 2, 3)";

const OVERLAYS = [
    { name: "append menu", root: "am-overlay-root", prefix: "am", badges: ["cat", "props"] },
    {
        name: "element template chooser",
        root: "etc-overlay-root",
        prefix: "etc",
        badges: ["cat", "props", "req", "ro", "opt"],
    },
] as const;

const mounted: HTMLElement[] = [];

afterEach(() => {
    mounted.splice(0).forEach((element) => element.remove());
    document.documentElement.removeAttribute("style");
});

function applyMode(element: HTMLElement, mode: Mode): void {
    element.setAttribute("data-bpmn-theme", mode === "light" ? "light" : "dark");
    if (mode === "high-contrast") {
        element.setAttribute("data-bpmn-contrast", "high");
    }
}

/** The append menu mounts inside the instance; the chooser outside, with the instance's attributes copied. */
function mountOverlay(rootClass: string, mode: Mode): HTMLElement {
    const overlay = document.createElement("div");
    overlay.className = rootClass;
    if (rootClass === "etc-overlay-root") {
        applyMode(overlay, mode);
        document.body.append(overlay);
        mounted.push(overlay);
        return overlay;
    }
    const instance = document.createElement("div");
    applyMode(instance, mode);
    instance.append(overlay);
    document.body.append(instance);
    mounted.push(instance);
    return overlay;
}

function resolve(scope: HTMLElement, property: "color" | "backgroundColor", value: string): string {
    const probe = document.createElement("span");
    probe.style[property] = value;
    scope.append(probe);
    const colour = getComputedStyle(probe)[property];
    probe.remove();
    return colour;
}

const srgb = (colour: string) => toSrgbChannels(colour);

describe.each(OVERLAYS)("the $name", ({ root, prefix, badges }) => {
    it.each(MODES)("sits on the raised surface with the text role in %s", (mode) => {
        const overlay = mountOverlay(root, mode);

        expect(srgb(resolve(overlay, "backgroundColor", `var(--${prefix}-bg)`))).toEqual(
            srgb(resolve(overlay, "backgroundColor", "var(--modeler-surface-raised)")),
        );
        expect(resolve(overlay, "color", `var(--${prefix}-text)`)).toBe(
            resolve(overlay, "color", "var(--modeler-text)"),
        );
    });

    it.each(MODES)("keeps every badge's text readable on its badge in %s", (mode) => {
        const overlay = mountOverlay(root, mode);

        for (const badge of badges) {
            const text = resolve(overlay, "color", `var(--${prefix}-badge-${badge}-text)`);
            const background = resolve(
                overlay,
                "backgroundColor",
                `var(--${prefix}-badge-${badge}-bg)`,
            );
            expect(contrastRatio(text, background), `${badge}`).toBeGreaterThanOrEqual(
                WCAG_AA_NORMAL_TEXT_CONTRAST,
            );
        }
    });

    it.each(MODES)("keeps the active chip's text readable on its fill in %s", (mode) => {
        const overlay = mountOverlay(root, mode);

        expect(
            contrastRatio(
                resolve(overlay, "color", `var(--${prefix}-accent-text)`),
                resolve(overlay, "backgroundColor", `var(--${prefix}-accent-bg)`),
            ),
        ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_CONTRAST);
    });

    it("lets no IDE colour reach it", () => {
        document.documentElement.style.setProperty("--vscode-editor-background", IDE_COLOUR);
        document.documentElement.style.setProperty("--vscode-editor-foreground", IDE_COLOUR);
        const overlay = mountOverlay(root, "dark");

        expect(resolve(overlay, "backgroundColor", `var(--${prefix}-bg)`)).not.toBe(IDE_COLOUR);
        expect(resolve(overlay, "color", `var(--${prefix}-text)`)).not.toBe(IDE_COLOUR);
    });
});

describe("the element template chooser's apply button", () => {
    it.each(MODES)("labels the primary action on the accent readably in %s", (mode) => {
        const overlay = mountOverlay("etc-overlay-root", mode);
        const button = Object.assign(document.createElement("button"), {
            className: "etc-apply-btn",
        });
        overlay.append(button);
        const style = getComputedStyle(button);

        expect(contrastRatio(style.color, style.backgroundColor)).toBeGreaterThanOrEqual(
            WCAG_AA_NORMAL_TEXT_CONTRAST,
        );
    });
});
