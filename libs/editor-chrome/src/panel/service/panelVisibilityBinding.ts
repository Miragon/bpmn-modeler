import {
    initialPanelVisibility,
    panelVisibilityAfter,
    type PanelVisibilityEffect,
    type PanelVisibilityEvent,
} from "../domain/panelVisibility";
import type { PanelStateStore } from "../port/panelStateStore";
import type { PropertiesPanelHandle } from "../port/propertiesPanelHandle";

export interface PanelVisibilityBinding {
    isDecided(): boolean;
    hostDefaultSettled(visible: boolean | undefined): void;
}

/**
 * The resizer reports every transition without an origin, so only the binder's
 * own `show` is tagged; any other transition, Shift+P and `p` included, is the user's.
 */
export function bindPanelVisibility(
    handle: PropertiesPanelHandle,
    store: PanelStateStore,
    report: (visible: boolean) => void,
): PanelVisibilityBinding {
    let applying = false;
    const initial = initialPanelVisibility(store.read()?.panelVisible);
    let state = initial.state;

    function perform(effects: readonly PanelVisibilityEffect[]): void {
        for (const effect of effects) {
            if (effect.kind === "show") {
                applying = true;
                try {
                    handle.setVisible(effect.visible);
                } finally {
                    applying = false;
                }
            } else {
                store.merge({ panelVisible: effect.visible });
                report(effect.visible);
            }
        }
    }

    function dispatch(event: PanelVisibilityEvent): void {
        const next = panelVisibilityAfter(state, event);
        state = next.state;
        perform(next.effects);
    }

    handle.onVisibilityChanged((visible) => {
        if (!applying) {
            dispatch({ kind: "userToggled", visible });
        }
    });
    perform(initial.effects);

    return {
        isDecided: () => state.decided,
        hostDefaultSettled: (visible) => dispatch({ kind: "hostDefaultSettled", visible }),
    };
}
