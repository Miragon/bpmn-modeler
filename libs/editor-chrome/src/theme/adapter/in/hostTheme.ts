/**
 * VS Code `<body>`-class theme adapter shared by the BPMN and DMN webview hosts.
 *
 * `@miragon/bpmn-modeler` / `@miragon/dmn-modeler` theme each modeler instance
 * through a per-instance attribute (`data-bpmn-theme` / `data-dmn-theme`) and
 * never read host chrome. This adapter is the host half of that contract: it
 * resolves the IDE's light/dark signal from the `vscode-*` body classes (VS Code
 * injects them; the IntelliJ host impersonates them) and drives two sinks — the
 * page-level scope on `<html>` (for host chrome and any surface with no modeler
 * instance) and the modeler instance's own `setTheme`. The scope attribute name
 * is injected by the caller so each webview keeps its package's CSS self-contained.
 *
 * App code may read `vscode-*` classes; the packages' architecture gates only
 * forbid them inside the published package sources.
 */

import { brandModeOf, type BrandMode, type HostColorThemeKind } from "@miragon/bpmn-modeler-shared";
import type {
    ResolvedThemeKind,
    SurfaceContrast,
    SurfaceThemeMode,
} from "@miragon/bpmn-modeler-types/domain";

import { DARK_PAINT_GATE_CLASS } from "./darkPaintGate";

export type HostThemeKind = ResolvedThemeKind;
export type HostThemeMode = SurfaceThemeMode;

// VS Code's light high contrast theme carries the plain high contrast class too, so it is read first.
function resolveHostColorThemeKind(): HostColorThemeKind {
    const classes = document.body.classList;
    if (classes.contains("vscode-high-contrast-light")) {
        return "highContrastLight";
    }
    if (classes.contains("vscode-high-contrast")) {
        return "highContrast";
    }
    return classes.contains("vscode-dark") ? "dark" : "light";
}

function hostBrandMode(): BrandMode {
    return brandModeOf(resolveHostColorThemeKind(), "automatic");
}

/** Resolves the IDE theme from the VS Code `<body>` classes. */
export function resolveHostThemeKind(): HostThemeKind {
    return hostBrandMode().theme;
}

/** Resolves the IDE's contrast from the VS Code `<body>` classes. */
export function resolveHostContrast(): SurfaceContrast {
    return hostBrandMode().contrast === "hoch" ? "high" : "normal";
}

/**
 * Applies the IDE's contrast now and on every change, until the returned
 * function is called. Independent of the theme mode: a forced light theme keeps
 * the IDE's high contrast, as an accessibility need.
 */
export function followHostContrast(apply: (contrast: SurfaceContrast) => void): () => void {
    let current = resolveHostContrast();
    apply(current);
    const observer = new MutationObserver(() => {
        const next = resolveHostContrast();
        if (next !== current) {
            current = next;
            apply(next);
        }
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
}

/**
 * Sets the page-level scope attribute on `<html>`, scoping the host chrome (page
 * background, panel dividers) and any surface that has no live modeler instance
 * to theme. `attribute` is the package's scope attribute
 * (`data-bpmn-theme` / `data-dmn-theme`). It also opens the host build's gate of the
 * dark default paint, which in a host is dark exactly when the page is.
 */
export function applyPageThemeScope(attribute: string, kind: HostThemeKind): void {
    document.documentElement.setAttribute(attribute, kind);
    document.documentElement.classList.toggle(DARK_PAINT_GATE_CLASS, kind === "dark");
}

/**
 * The contrast half of {@link applyPageThemeScope}: overlays and surfaces themed
 * by the page scope follow the IDE's high contrast through it.
 */
export function applyPageContrastScope(attribute: string, contrast: SurfaceContrast): void {
    if (contrast === "high") {
        document.documentElement.setAttribute(attribute, contrast);
    } else {
        document.documentElement.removeAttribute(attribute);
    }
}

export interface HostThemeAdapter {
    /**
     * `"automatic"` follows the VS Code `<body>` class live via a
     * MutationObserver; a forced `"light"`/`"dark"` stops the observer so the
     * fixed choice is not overwritten on the next `<body>`-class mutation.
     */
    setMode(mode: HostThemeMode): void;
    dispose(): void;
}

/**
 * Builds an adapter that invokes `apply` with the resolved kind whenever the
 * mode or (in automatic mode) the live `<body>` class changes. `mode` starts
 * `undefined`, so a first `setMode("automatic")` engages rather than
 * short-circuiting on the same-mode guard.
 */
export function createHostThemeAdapter(apply: (kind: HostThemeKind) => void): HostThemeAdapter {
    let currentMode: HostThemeMode | undefined;
    let observer: MutationObserver | undefined;

    const startObserver = (): void => {
        if (observer) {
            return;
        }
        observer = new MutationObserver(() => {
            if (currentMode === "automatic") {
                apply(resolveHostThemeKind());
            }
        });
        observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    };

    const stopObserver = (): void => {
        observer?.disconnect();
        observer = undefined;
    };

    return {
        setMode(mode: HostThemeMode): void {
            if (mode === currentMode) {
                return;
            }
            currentMode = mode;

            if (mode === "automatic") {
                apply(resolveHostThemeKind());
                startObserver();
            } else {
                stopObserver();
                apply(mode);
            }
        },
        dispose(): void {
            stopObserver();
        },
    };
}
