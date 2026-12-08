import "../../../../libs/editor-chrome/src/panel/adapter/in/panelChrome.css";
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "../adapter/in/diff.css";

import {
    applyPageContrastScope,
    applyPageThemeScope,
    createHostThemeAdapter,
    followHostContrast,
    installGlobalErrorForwarding,
    installZoomKeyGuard,
    mountEditorCanvas,
    resolveHostContrast,
    resolveHostThemeKind,
} from "@miragon/bpmn-modeler-editor-chrome";
import { createDiffViewer } from "@miragon/dmn-modeler";

import { DiffMode } from "../adapter/in/diffMode";
import type { DmnDiffPaneHost } from "../port/dmnHost";

/**
 * Starts the page as one side of a DMN diff in the shell's empty `#app`: a
 * read-only viewer, the legend over it, and the theme following the IDE.
 *
 * @returns Stops the pane and destroys its viewer.
 */
export function bootstrapDiffPane(host: DmnDiffPaneHost): () => void {
    const { canvas, dropZone } = mountEditorCanvas(requireElement("#app"));
    document.body.classList.add("dmn-diff-page");
    const stopErrorForwarding = installGlobalErrorForwarding((command) =>
        host.postMessage(command),
    );
    const stopZoomKeyGuard = installZoomKeyGuard();

    const viewer = createDiffViewer(canvas, {
        theme: resolveHostThemeKind(),
        contrast: resolveHostContrast(),
        // The bar and the side label below it sit there.
        topInset: 72,
    });
    const themeAdapter = createHostThemeAdapter((kind) => {
        applyPageThemeScope("data-dmn-theme", kind);
        viewer.setTheme(kind);
    });
    themeAdapter.setMode("automatic");
    const stopFollowingContrast = followHostContrast((contrast) => {
        applyPageContrastScope("data-dmn-contrast", contrast);
        viewer.setContrast(contrast);
    });

    const stopMode = new DiffMode(viewer, dropZone, host).start();
    return () => {
        stopMode();
        themeAdapter.dispose();
        stopFollowingContrast();
        stopErrorForwarding();
        stopZoomKeyGuard();
        viewer.destroy();
    };
}

function requireElement(selector: string): HTMLElement {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) {
        throw new Error(`Missing required DMN diff element <${selector}>`);
    }
    return element;
}
