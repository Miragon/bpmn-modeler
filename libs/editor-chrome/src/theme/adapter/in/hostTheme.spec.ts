// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    applyPageContrastScope,
    applyPageThemeScope,
    createHostThemeAdapter,
    followHostContrast,
    resolveHostContrast,
    resolveHostThemeKind,
    type HostThemeKind,
} from "./hostTheme";
import { DARK_PAINT_GATE_CLASS } from "./darkPaintGate";

/**
 * The shared VS Code `<body>`-class theme adapter both webview hosts use. The
 * lib's default vitest env is `node`, so this file opts into jsdom for `document`
 * and `MutationObserver`.
 */

// jsdom delivers MutationObserver callbacks on a microtask; flush them.
const flushObservers = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("resolveHostThemeKind", () => {
    beforeEach(() => {
        document.body.className = "";
        document.documentElement.removeAttribute("data-bpmn-theme");
        document.documentElement.removeAttribute("data-dmn-theme");
    });

    it("resolves dark from vscode-dark", () => {
        document.body.classList.add("vscode-dark");
        expect(resolveHostThemeKind()).toBe("dark");
    });

    it("resolves dark from vscode-high-contrast", () => {
        document.body.classList.add("vscode-high-contrast");
        expect(resolveHostThemeKind()).toBe("dark");
    });

    // VS Code's light high contrast theme also carries the plain high contrast class.
    it("resolves light from vscode-high-contrast-light", () => {
        document.body.classList.add("vscode-high-contrast", "vscode-high-contrast-light");
        expect(resolveHostThemeKind()).toBe("light");
    });

    it("resolves light otherwise", () => {
        document.body.classList.add("vscode-light");
        expect(resolveHostThemeKind()).toBe("light");
    });
});

describe("applyPageThemeScope", () => {
    afterEach(() => {
        document.documentElement.removeAttribute("data-dmn-theme");
        document.documentElement.classList.remove(DARK_PAINT_GATE_CLASS);
    });

    it("sets the given attribute on <html>", () => {
        applyPageThemeScope("data-dmn-theme", "dark");
        expect(document.documentElement.getAttribute("data-dmn-theme")).toBe("dark");
    });

    it("opens the host build's gate of the dark default paint while the page is dark", () => {
        applyPageThemeScope("data-bpmn-theme", "dark");
        const darkOpens = document.documentElement.classList.contains(DARK_PAINT_GATE_CLASS);
        applyPageThemeScope("data-bpmn-theme", "light");

        expect(darkOpens).toBe(true);
        expect(document.documentElement.classList.contains(DARK_PAINT_GATE_CLASS)).toBe(false);
    });
});

describe("applyPageContrastScope", () => {
    it("marks <html> for high contrast and clears it for normal contrast", () => {
        applyPageContrastScope("data-bpmn-contrast", "high");
        const marked = document.documentElement.getAttribute("data-bpmn-contrast");
        applyPageContrastScope("data-bpmn-contrast", "normal");

        expect(marked).toBe("high");
        expect(document.documentElement.hasAttribute("data-bpmn-contrast")).toBe(false);
    });
});

describe("createHostThemeAdapter", () => {
    beforeEach(() => {
        document.body.className = "";
    });

    it("engages on the first automatic call and follows a live body-class change", async () => {
        const applied: HostThemeKind[] = [];
        const adapter = createHostThemeAdapter((kind) => applied.push(kind));

        adapter.setMode("automatic");
        expect(applied).toEqual(["light"]);

        document.body.classList.add("vscode-dark");
        await flushObservers();
        expect(applied[applied.length - 1]).toBe("dark");

        adapter.dispose();
    });

    it("a forced mode stops following the body class", async () => {
        const applied: HostThemeKind[] = [];
        const adapter = createHostThemeAdapter((kind) => applied.push(kind));

        adapter.setMode("automatic");
        adapter.setMode("light");
        expect(applied[applied.length - 1]).toBe("light");

        document.body.classList.add("vscode-dark");
        await flushObservers();
        expect(applied[applied.length - 1]).toBe("light");

        adapter.dispose();
    });

    it("dispose disconnects the observer", async () => {
        const apply = vi.fn();
        const adapter = createHostThemeAdapter(apply);

        adapter.setMode("automatic");
        adapter.dispose();
        apply.mockClear();

        document.body.classList.add("vscode-dark");
        await flushObservers();
        expect(apply).not.toHaveBeenCalled();
    });
});

describe("resolveHostContrast", () => {
    beforeEach(() => {
        document.body.className = "";
    });

    it.each([
        ["vscode-light", "normal"],
        ["vscode-dark", "normal"],
        ["vscode-high-contrast", "high"],
        ["vscode-high-contrast vscode-high-contrast-light", "high"],
    ])("reads %s as %s contrast", (classes, contrast) => {
        document.body.className = classes;
        expect(resolveHostContrast()).toBe(contrast);
    });
});

describe("followHostContrast", () => {
    beforeEach(() => {
        document.body.className = "vscode-dark";
    });

    it("applies the current contrast and each change", async () => {
        const apply = vi.fn();
        const stop = followHostContrast(apply);

        document.body.className = "vscode-high-contrast";
        await flushObservers();
        document.body.className = "vscode-high-contrast vscode-high-contrast-light";
        await flushObservers();
        document.body.className = "vscode-light";
        await flushObservers();
        stop();

        expect(apply.mock.calls).toEqual([["normal"], ["high"], ["normal"]]);
    });

    it("stops following once stopped", async () => {
        const apply = vi.fn();
        const stop = followHostContrast(apply);

        stop();
        document.body.className = "vscode-high-contrast";
        await flushObservers();

        expect(apply.mock.calls).toEqual([["normal"]]);
    });
});
