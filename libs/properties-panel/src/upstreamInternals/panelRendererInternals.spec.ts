import { h, render } from "@bpmn-io/properties-panel/preact";
import { describe, expect, it } from "vitest";

import { readRemountablePanel } from "./panelRendererInternals";

const noop = (): void => undefined;

describe("readRemountablePanel", () => {
    it.each([
        {
            name: "_render",
            renderer: { _destroy: noop, _layoutConfig: undefined, _container: document.body },
        },
        {
            name: "_destroy",
            renderer: { _render: noop, _layoutConfig: undefined, _container: document.body },
        },
        {
            name: "_layoutConfig",
            renderer: { _render: noop, _destroy: noop, _container: document.body },
        },
        {
            name: "_container",
            renderer: { _render: noop, _destroy: noop, _layoutConfig: undefined },
        },
    ])("names $name when the renderer lacks it", ({ name, renderer }) => {
        expect(() => readRemountablePanel(renderer)).toThrow(name);
    });

    it("remounts by unmounting the drawn panel only, and hands the layout to the next mount", () => {
        const calls: string[] = [];
        const container = document.createElement("div");
        const renderer = {
            _container: container,
            _layoutConfig: undefined as unknown,
            _render(element: unknown) {
                calls.push(
                    `render ${String(element)} with ${JSON.stringify(this._layoutConfig)} ` +
                        `over "${container.textContent}"`,
                );
            },
            // The upstream renderer's also drops its own listeners, which a remount must keep.
            _destroy() {
                calls.push("destroy");
            },
        };
        render(h("span", null, "drawn"), container);
        const panel = readRemountablePanel(renderer);

        panel.keepLayout({ open: true });
        panel.remount("Task_1");
        panel.unmount();

        expect(calls).toEqual(['render Task_1 with {"open":true} over ""', "destroy"]);
    });
});
