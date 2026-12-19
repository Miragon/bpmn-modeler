/**
 * @internal The editor page around a canvas and its properties panel, for the
 * webviews and the Orca editors. Its look is `panelChrome.css` beside it, which
 * every page that mounts it imports. Not part of the modeler public API.
 */
import { INITIALLY_COLLAPSED_PANEL_ATTRIBUTE } from "@miragon/bpmn-modeler-shared";
import type { Translate } from "@miragon/bpmn-modeler-types/domain";

import type { PanelStateStore } from "../../port/panelStateStore";
import type { PropertiesPanelHandle } from "../../port/propertiesPanelHandle";
import {
    bindPanelVisibility,
    type PanelVisibilityBinding,
} from "../../service/panelVisibilityBinding";
import { bindPanelWidth } from "../../service/propertiesPanelWidthBinding";
import { PanelHeader } from "./panelHeader";
import { installPanelShortcuts } from "./propertiesPanelFocus";
import { initResizer } from "./propertiesPanelResizer";

const COLLAPSED_CLASS = "collapsed";

export interface PanelChromeOptions {
    store: PanelStateStore;
    /** Receives a visibility the user chose, to report as the host's new default. */
    onVisibilityChosen?: (visible: boolean) => void;
    translate: Translate;
    /** Re-applies the header's labels on a language change; returns the unsubscribe. */
    onLanguageChange: (apply: () => void) => () => void;
    focusCanvas: () => void;
    isCanvasFocused: () => boolean;
    /** Closes the panel shortcuts, for a view without a canvas or before the editor is ready. */
    isEnabled?: () => boolean;
    /** Escape anywhere moves focus to the canvas. */
    escapeToCanvas?: boolean;
}

export interface EditorCanvas {
    dropZone: HTMLElement;
    canvas: HTMLElement;
}

export interface PanelChrome extends EditorCanvas {
    resizer: HTMLElement;
    /** The resizer collapses it. */
    panelHost: HTMLElement;
    /** The properties panel's parent and the root the shortcuts focus into. */
    panelMount: HTMLElement;
    /** The panel header's leading content; holds the panel's title until a client puts its own there. */
    headerSlot: HTMLElement;
    panel: PropertiesPanelHandle;
    visibility: PanelVisibilityBinding;
    /** Leaves the panel, its resizer and its edge button out, for a view the panel does not serve. */
    hidePanel(hidden: boolean): void;
    /** Removes the shortcuts and the listeners of the resizer and the header; the markup stays. */
    dispose(): void;
}

function element(className: string, id: string): HTMLElement {
    const node = document.createElement("div");
    node.className = className;
    node.id = id;
    return node;
}

/** The canvas alone, for a page without a properties panel such as a diff pane. */
export function mountEditorCanvas(root: HTMLElement): EditorCanvas {
    const dropZone = element("content with-diagram", "js-drop-zone");
    const canvas = element("canvas", "js-canvas");
    dropZone.append(canvas);
    root.classList.add("editor-page");
    root.replaceChildren(dropZone);
    return { dropZone, canvas };
}

/**
 * Replaces the root's content with the canvas, the resizer and the properties
 * panel with its header, and binds the panel's width, visibility, labels and shortcuts.
 */
export function mountPanelChrome(root: HTMLElement, options: PanelChromeOptions): PanelChrome {
    const { dropZone, canvas } = mountEditorCanvas(root);
    const resizer = element("panel-resizer", "js-panel-resizer");
    const panelHost = element("properties-panel-parent", "js-properties-panel");
    const panelMount = element("panel-mount", "js-properties-panel-mount");
    if (root.hasAttribute(INITIALLY_COLLAPSED_PANEL_ATTRIBUTE)) {
        resizer.classList.add(COLLAPSED_CLASS);
        panelHost.classList.add(COLLAPSED_CLASS);
        panelHost.style.width = "0";
    }

    const panel = initResizer({ resizer, panel: panelHost });
    const header = new PanelHeader({
        panelHost,
        panel,
        translate: options.translate,
        onLanguageChange: options.onLanguageChange,
        focusCanvas: options.focusCanvas,
    });
    panelHost.append(header.header, panelMount);
    dropZone.append(header.edgeButton, resizer, panelHost);
    bindPanelWidth(panel, options.store);
    const visibility = bindPanelVisibility(panel, options.store, (visible) =>
        options.onVisibilityChosen?.(visible),
    );
    const removeShortcuts = installPanelShortcuts(
        {
            handle: panel,
            focusCanvas: options.focusCanvas,
            isCanvasFocused: options.isCanvasFocused,
            isEnabled: options.isEnabled,
            escapeToCanvas: options.escapeToCanvas,
        },
        { getPanelRoot: () => panelMount },
    );

    return {
        dropZone,
        canvas,
        resizer,
        panelHost,
        panelMount,
        headerSlot: header.slot,
        panel,
        visibility,
        hidePanel(hidden) {
            panelHost.hidden = hidden;
            resizer.hidden = hidden;
            header.hideWithPanel(hidden);
        },
        dispose() {
            removeShortcuts();
            header.dispose();
            panel.dispose();
        },
    };
}
