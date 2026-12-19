import type { Translate } from "@miragon/bpmn-modeler-types/domain";
import { createElement, PanelRightClose, PanelRightOpen, type IconNode } from "lucide";

import type { PropertiesPanelHandle } from "../../port/propertiesPanelHandle";

const SHORTCUT = "Shift+P";

export interface PanelHeaderOptions {
    panelHost: HTMLElement;
    panel: PropertiesPanelHandle;
    translate: Translate;
    /** Re-applies the labels on a language change; returns the unsubscribe. */
    onLanguageChange: (apply: () => void) => () => void;
    focusCanvas: () => void;
}

/**
 * The properties panel's header (a slot for its title and a close button) and the edge button
 * that reopens the collapsed panel. Whichever closes or opens the panel, focus that was in it
 * moves to the edge button, and focus on the edge button moves to the close button.
 */
export class PanelHeader {
    readonly header: HTMLElement;
    readonly slot: HTMLElement;
    readonly edgeButton: HTMLButtonElement;
    private readonly title: HTMLElement;
    private readonly closeButton: HTMLButtonElement;
    private readonly listeners = new AbortController();
    private readonly stopRelabelling: () => void;
    private hiddenWithPanel = false;

    constructor(private readonly options: PanelHeaderOptions) {
        this.title = PanelHeader.element("span", "panel-header-title");
        this.slot = PanelHeader.element("div", "panel-header-slot");
        this.slot.append(this.title);
        this.closeButton = this.iconButton("panel-header-close", PanelRightClose, () =>
            options.panel.setVisible(false),
        );
        this.header = PanelHeader.element("header", "panel-header");
        this.header.append(this.slot, this.closeButton);

        this.edgeButton = this.iconButton("panel-edge-toggle", PanelRightOpen, () =>
            options.panel.setVisible(true),
        );
        this.edgeButton.id = "js-panel-edge-toggle";
        this.edgeButton.setAttribute("aria-expanded", "false");
        this.edgeButton.setAttribute("aria-controls", options.panelHost.id);

        options.panelHost.setAttribute("role", "complementary");
        options.panel.onVisibilityChanged((visible) => this.followVisibility(visible));
        this.showEdgeButtonPerState();
        this.applyLabels();
        this.stopRelabelling = options.onLanguageChange(() => this.applyLabels());
    }

    /** Leaves the edge button out with the panel, for a view the panel does not serve. */
    hideWithPanel(hidden: boolean): void {
        const hadFocus = document.activeElement === this.edgeButton;
        this.hiddenWithPanel = hidden;
        this.showEdgeButtonPerState();
        if (hidden && hadFocus) this.options.focusCanvas();
    }

    dispose(): void {
        if (this.listeners.signal.aborted) return;
        this.listeners.abort();
        this.stopRelabelling();
    }

    private followVisibility(visible: boolean): void {
        if (this.listeners.signal.aborted) return;
        this.showEdgeButtonPerState();
        if (visible) {
            if (document.activeElement === this.edgeButton) this.closeButton.focus();
            return;
        }
        // After the caller's own hand-over: Shift+P sends a field's focus to the canvas.
        queueMicrotask(() => {
            if (this.options.panelHost.contains(document.activeElement)) this.edgeButton.focus();
        });
    }

    private showEdgeButtonPerState(): void {
        this.edgeButton.hidden = this.hiddenWithPanel || this.options.panel.isVisible();
    }

    private applyLabels(): void {
        const { translate, panelHost } = this.options;
        const title = translate("Properties");
        // A client's own slot content replaced the title; relabelling the detached one is harmless.
        this.title.textContent = title;
        panelHost.setAttribute("aria-label", title);
        PanelHeader.label(this.closeButton, translate("Close properties panel"));
        PanelHeader.label(this.edgeButton, translate("Open properties panel"));
    }

    private iconButton(className: string, icon: IconNode, onClick: () => void): HTMLButtonElement {
        const button = PanelHeader.element("button", className);
        button.type = "button";
        button.setAttribute("aria-keyshortcuts", SHORTCUT);
        button.append(
            createElement(icon, {
                "width": 16,
                "height": 16,
                "stroke-width": 2.5,
                "aria-hidden": "true",
                "focusable": "false",
            }),
        );
        button.addEventListener("click", onClick, { signal: this.listeners.signal });
        return button;
    }

    private static label(button: HTMLButtonElement, action: string): void {
        button.setAttribute("aria-label", action);
        button.title = `${action} (${SHORTCUT})`;
    }

    private static element<K extends keyof HTMLElementTagNameMap>(
        tag: K,
        className: string,
    ): HTMLElementTagNameMap[K] {
        const created = document.createElement(tag);
        created.className = className;
        return created;
    }
}
