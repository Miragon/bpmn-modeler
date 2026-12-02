// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { focusPropertiesPanel, togglePropertiesPanel } from "../adapter/in/propertiesPanelFocus";
import { initResizer } from "../adapter/in/propertiesPanelResizer";
import type { PropertiesPanelUiState } from "../domain/propertiesPanelUiState";
import type { PropertiesPanelHandle } from "../port/propertiesPanelHandle";
import { bindPanelVisibility } from "./panelVisibilityBinding";

describe("bindPanelVisibility", () => {
    const liveHandles: PropertiesPanelHandle[] = [];

    afterEach(() => {
        for (const handle of liveHandles.splice(0)) {
            handle.dispose();
        }
        document.body.replaceChildren();
    });

    function memoryStore(initial?: PropertiesPanelUiState) {
        let state = initial;
        return {
            read: () => state,
            merge: vi.fn((partial: Partial<PropertiesPanelUiState>) => {
                state = { ...state, ...partial };
            }),
        };
    }

    function bind(saved?: PropertiesPanelUiState) {
        document.body.innerHTML = `
            <div id="js-properties-panel"><input /></div>
            <div id="js-panel-resizer"></div>
        `;
        const handle = initResizer({
            resizer: document.getElementById("js-panel-resizer")!,
            panel: document.getElementById("js-properties-panel")!,
            getToggleLabel: (state) => state,
        });
        liveHandles.push(handle);
        const store = memoryStore(saved);
        const report = vi.fn();
        const binding = bindPanelVisibility(handle, store, report);
        return { handle, store, report, binding };
    }

    const isCollapsed = () =>
        document.getElementById("js-properties-panel")!.classList.contains("collapsed");
    const clickToggle = () =>
        document.querySelector<HTMLButtonElement>(".panel-resizer-toggle")!.click();

    it("applies a saved visibility at once without remembering it", () => {
        const { store, report, binding } = bind({ panelVisible: false });

        expect(isCollapsed()).toBe(true);
        expect(binding.isDecided()).toBe(true);
        expect(store.merge).not.toHaveBeenCalled();
        expect(report).not.toHaveBeenCalled();
    });

    it("does not remember a visibility it applied itself", () => {
        const { store, report, binding } = bind();
        expect(binding.isDecided()).toBe(false);

        binding.hostDefaultSettled(false);

        expect(isCollapsed()).toBe(true);
        expect(binding.isDecided()).toBe(true);
        expect(store.merge).not.toHaveBeenCalled();
        expect(report).not.toHaveBeenCalled();
    });

    it("remembers a toggle made before the host default and keeps it", () => {
        const { store, report, binding } = bind();

        clickToggle();
        binding.hostDefaultSettled(true);

        expect(isCollapsed()).toBe(true);
        expect(binding.isDecided()).toBe(true);
        expect(store.merge).toHaveBeenCalledExactlyOnceWith({ panelVisible: false });
        expect(report).toHaveBeenCalledExactlyOnceWith(false);
    });

    const panelRoot = () => document.getElementById("js-properties-panel");

    it.each<[string, boolean, (handle: PropertiesPanelHandle) => void]>([
        [
            "Shift+P",
            false,
            (handle) => togglePropertiesPanel(handle, () => undefined, { getPanelRoot: panelRoot }),
        ],
        [
            "p",
            true,
            (handle) =>
                focusPropertiesPanel(handle, {
                    getPanelRoot: panelRoot,
                    schedule: () => undefined,
                }),
        ],
    ])("remembers a %s toggle after boot", (_, toggledTo, pressShortcut) => {
        const { handle, store, report, binding } = bind();
        binding.hostDefaultSettled(!toggledTo);

        pressShortcut(handle);

        expect(isCollapsed()).toBe(!toggledTo);
        expect(store.merge).toHaveBeenCalledExactlyOnceWith({ panelVisible: toggledTo });
        expect(report).toHaveBeenCalledExactlyOnceWith(toggledTo);
    });
});
