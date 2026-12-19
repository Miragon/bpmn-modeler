import type { WebviewPanel } from "vscode";

import { describePageVisibilityContract } from "@miragon/bpmn-modeler-core/testing";

import { webviewPanelVisibility } from "./webviewPanelVisibility";

/** The view state VS Code and Theia keep on a custom editor's panel, and its change event. */
class FakeWebviewPanel {
    visible = true;
    private readonly listeners = new Set<() => void>();

    constructor(readonly options: { readonly retainContextWhenHidden: boolean }) {}

    onDidChangeViewState(listener: () => void) {
        this.listeners.add(listener);
        return { dispose: () => this.listeners.delete(listener) };
    }

    show(visible: boolean): void {
        this.visible = visible;
        this.listeners.forEach((listener) => listener());
    }
}

/** The editor's hand on its page: it blanks the page while hidden. */
class FakePageParking {
    private parked = false;
    private readonly listeners = new Set<() => void>();

    isParked(): boolean {
        return this.parked;
    }

    onDidPark(listener: () => void) {
        this.listeners.add(listener);
        return { dispose: () => this.listeners.delete(listener) };
    }

    park(): void {
        this.parked = true;
        this.listeners.forEach((listener) => listener());
    }
}

for (const retainContextWhenHidden of [true, false]) {
    describePageVisibilityContract(
        `webviewPanelVisibility of a panel retained ${retainContextWhenHidden}`,
        () => {
            const panel = new FakeWebviewPanel({ retainContextWhenHidden });
            const parking = new FakePageParking();
            return {
                report: webviewPanelVisibility(panel as unknown as WebviewPanel, parking),
                keepsPageWhenHidden: retainContextWhenHidden,
                hideTab: () => panel.show(false),
                showTab: () => panel.show(true),
                ...(retainContextWhenHidden && { parkTab: () => parking.park() }),
            };
        },
    );
}
