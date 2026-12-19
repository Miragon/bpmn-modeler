import type { WebviewPanel } from "vscode";

import { pageVisibility, PageVisibilityReport } from "@miragon/bpmn-modeler-core";

/** The editor's hand on its page: whether it blanked the page while hidden, and when it does. */
export interface PageParking {
    isParked(): boolean;
    onDidPark(listener: () => void): { dispose(): void };
}

/** VS Code and Theia copy the registration's `retainContextWhenHidden` into the panel's options. */
export function webviewPanelVisibility(
    panel: WebviewPanel,
    parking?: PageParking,
): PageVisibilityReport {
    const current = () =>
        pageVisibility({
            visible: panel.visible,
            keptWhenHidden: panel.options.retainContextWhenHidden === true,
            parked: parking?.isParked(),
        });
    return {
        current,
        onDidChange: (callback) => {
            const viewStates = panel.onDidChangeViewState(() => callback(current()));
            const parks = parking?.onDidPark(() => callback(current()));
            return {
                dispose: () => {
                    viewStates.dispose();
                    parks?.dispose();
                },
            };
        },
    };
}
