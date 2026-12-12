import type { WebviewPanel } from "vscode";

import { pageVisibility, PageVisibilityReport } from "@miragon/bpmn-modeler-core";

/** VS Code and Theia copy the registration's `retainContextWhenHidden` into the panel's options. */
export function webviewPanelVisibility(panel: WebviewPanel): PageVisibilityReport {
    const current = () =>
        pageVisibility({
            visible: panel.visible,
            keptWhenHidden: panel.options.retainContextWhenHidden === true,
        });
    return {
        current,
        onDidChange: (callback) => panel.onDidChangeViewState(() => callback(current())),
    };
}
