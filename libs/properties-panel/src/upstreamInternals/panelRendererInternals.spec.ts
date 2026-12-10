import { describe, expect, it } from "vitest";

import { readRemountablePanel } from "./panelRendererInternals";

const noop = (): void => undefined;

describe("readRemountablePanel", () => {
    it.each([
        { name: "_render", renderer: { _destroy: noop, _layoutConfig: undefined } },
        { name: "_destroy", renderer: { _render: noop, _layoutConfig: undefined } },
        {
            name: "_layoutConfig",
            renderer: { _render: noop, _destroy: noop },
        },
    ])("names $name when the renderer lacks it", ({ name, renderer }) => {
        expect(() => readRemountablePanel(renderer)).toThrow(name);
    });

    it("remounts in order, unmounting first, and hands the layout to the next mount", () => {
        const calls: string[] = [];
        const renderer = {
            _layoutConfig: undefined as unknown,
            _render(element: unknown) {
                calls.push(`render ${String(element)} with ${JSON.stringify(this._layoutConfig)}`);
            },
            _destroy() {
                calls.push("destroy");
            },
        };
        const panel = readRemountablePanel(renderer);

        panel.keepLayout({ open: true });
        panel.remount("Task_1");
        panel.unmount();

        expect(calls).toEqual(["destroy", 'render Task_1 with {"open":true}', "destroy"]);
    });
});
