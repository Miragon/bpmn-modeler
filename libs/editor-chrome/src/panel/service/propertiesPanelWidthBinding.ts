import { restorablePanelWidth } from "../domain/propertiesPanelWidth";
import type { PanelStateStore } from "../port/panelStateStore";
import type { PropertiesPanelHandle } from "../port/propertiesPanelHandle";

/** Bind before the panel visibility, so a saved-open panel reveals at its saved width. */
export function bindPanelWidth(handle: PropertiesPanelHandle, store: PanelStateStore): void {
    const savedWidth = restorablePanelWidth(store.read()?.panelWidth);
    if (savedWidth !== undefined) {
        handle.setOpenWidth(savedWidth);
    }
    handle.onOpenWidthChanged((panelWidth) => store.merge({ panelWidth }));
}
