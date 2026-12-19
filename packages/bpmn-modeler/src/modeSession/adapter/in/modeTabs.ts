import { i18n } from "@miragon/bpmn-modeler-i18n";
import { extras as i18nExtras } from "@miragon/bpmn-modeler-i18n-extras";
import { SURFACE_MODES, type SurfaceMode, type Translate } from "@miragon/bpmn-modeler-types";

import { modeEntry, stampModeHost, type ModeSwitchState } from "./modeSwitchLabels";

export interface ModeTabsOptions {
    /**
     * The element the tab list replaces the content of, such as a properties-panel header;
     * its previous content comes back on {@link ModeTabs.destroy}.
     */
    tabsEl: HTMLElement;
    /** Optional element that carries `data-surface-mode` / `aria-busy`. */
    host?: HTMLElement;
    /** Which modes to offer, in order; defaults to all three. Below two, no tabs. */
    modes?: readonly SurfaceMode[];
    /** Translates the labels; defaults to the modeler's i18n (extended with the overlay). */
    translate?: Translate;
    /** Re-applies the labels on change (e.g. language switch); a returned unsubscribe runs on destroy. */
    onLabelChange?: (apply: () => void) => void | (() => void);
    onSelect: (mode: SurfaceMode) => void;
    /** Escape on a tab, e.g. to return focus to the canvas. */
    onEscape?: () => void;
}

export interface ModeTabs {
    render(state: ModeSwitchState): void;
    destroy(): void;
}

const FOCUS_KEYS = ["ArrowLeft", "ArrowRight", "Home", "End"];

/**
 * Builds View · Design · Implement as tabs inside `tabsEl`. A tab is chosen with a click, Enter
 * or Space; the arrow keys only move focus, because a switch may rebuild the surface. The tabs
 * name no `aria-controls`: the panel body they switch is rebuilt by the chosen surface and has no
 * stable id. {@link ModeTabs.render} re-derives labels, selection and availability.
 *
 * With fewer than two modes it mounts nothing, leaves `tabsEl` as it is and still stamps `host`, so
 * a single-mode session shows no control.
 */
export function mountModeTabs(options: ModeTabsOptions): ModeTabs {
    const modes = options.modes ?? SURFACE_MODES;
    const t = options.translate ?? defaultTranslate();
    let lastState: ModeSwitchState | undefined;

    if (modes.length < 2) {
        return { render: (state) => stampModeHost(options.host, state), destroy: () => undefined };
    }

    const previousContent = [...options.tabsEl.childNodes];
    const tabList = document.createElement("div");
    tabList.className = "mode-tabs";
    tabList.setAttribute("role", "tablist");
    const tabs = new Map(modes.map((mode) => [mode, modeTab(mode)]));
    tabList.append(...tabs.values());
    options.tabsEl.replaceChildren(tabList);

    function modeTab(mode: SurfaceMode): HTMLButtonElement {
        const tab = document.createElement("button");
        tab.type = "button";
        tab.className = "mode-tab";
        tab.dataset.mode = mode;
        tab.setAttribute("role", "tab");
        const label = document.createElement("span");
        label.className = "mode-tab-label";
        // A hidden bold copy keeps the width when the selection changes the weight.
        const widthKeeper = document.createElement("span");
        widthKeeper.className = "mode-tab-width";
        widthKeeper.setAttribute("aria-hidden", "true");
        tab.append(label, widthKeeper);
        tab.addEventListener("click", () => {
            const chosen = lastState && mode !== lastState.mode;
            if (!chosen || tab.getAttribute("aria-disabled") === "true") return;
            // A switch that rebuilds the surface locks the page, which drops this focus.
            refocusAfterSwitch = tabList.contains(document.activeElement);
            options.onSelect(mode);
        });
        tab.addEventListener("keydown", (event) => onKey(event, mode));
        return tab;
    }

    function onKey(event: KeyboardEvent, mode: SurfaceMode): void {
        if (event.key === "Escape") {
            options.onEscape?.();
            return;
        }
        if (!FOCUS_KEYS.includes(event.key)) return;
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        const order = [...tabs.keys()];
        const index = order.indexOf(mode);
        const target = {
            ArrowLeft: (index - 1 + order.length) % order.length,
            ArrowRight: (index + 1) % order.length,
            Home: 0,
            End: order.length - 1,
        }[event.key]!;
        tabs.get(order[target])!.focus();
    }

    function applyLabels(state: ModeSwitchState): void {
        tabList.setAttribute("aria-label", t("Mode"));
        for (const [mode, tab] of tabs) {
            const entry = modeEntry(t, mode, state.engine);
            const selected = mode === state.mode;
            tab.querySelector(".mode-tab-label")!.textContent = entry.label;
            tab.querySelector(".mode-tab-width")!.textContent = entry.label;
            tab.setAttribute("aria-selected", selected ? "true" : "false");
            tab.tabIndex = selected ? 0 : -1;
            tab.title = entry.unavailableReason ?? entry.description;
            if (entry.unavailableReason) tab.setAttribute("aria-disabled", "true");
            else tab.removeAttribute("aria-disabled");
        }
    }

    const stopRelabelling = (options.onLabelChange ?? ((apply) => i18n.onChange(apply)))(() => {
        if (lastState) applyLabels(lastState);
    });

    let refocusAfterSwitch = false;
    // Never takes the focus from where the user has moved it meanwhile.
    const focusIsLostOrOnTabs = () =>
        document.activeElement === null ||
        document.activeElement === document.body ||
        tabList.contains(document.activeElement);
    let destroyed = false;

    return {
        render(state) {
            lastState = state;
            stampModeHost(options.host, state);
            applyLabels(state);
            if (!state.busy && refocusAfterSwitch) {
                refocusAfterSwitch = false;
                if (focusIsLostOrOnTabs()) tabs.get(state.mode)?.focus();
            }
        },
        destroy() {
            if (destroyed) return;
            destroyed = true;
            stopRelabelling?.();
            options.tabsEl.replaceChildren(...previousContent);
            tabs.clear();
        },
    };
}

function defaultTranslate(): Translate {
    // The overlay supplies strings the shared translations lack, before any surface exists.
    i18n.extend(i18nExtras);
    return (template, replacements) => i18n.translate(template, replacements);
}
