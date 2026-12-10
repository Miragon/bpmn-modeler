/**
 * Typed adapter around the private members the fork's renderer shares with
 * bpmn-js-properties-panel 5.65's: `_layoutConfig` is the layout the next mount
 * opens with, `_render` and `_destroy` mount and unmount the panel, and neither
 * renderer offers them publicly. A shape change throws a located error here,
 * and the upstream-shape test pins the installed renderer.
 */

/** A properties panel that can be drawn again from scratch. */
export interface RemountablePanel {
    /** The layout the next mount opens with. */
    keepLayout(layout: unknown): void;
    remount(element: unknown): void;
    unmount(): void;
}

interface PanelRendererShape {
    _layoutConfig?: unknown;
    readonly _render?: unknown;
    readonly _destroy?: unknown;
}

function shapeChanged(expected: string): Error {
    return new Error(
        `properties panel renderer internal shape changed: expected ${expected}. ` +
            "Update the properties panel's panelRendererInternals.ts and its shape test.",
    );
}

/** @throws {Error} When the renderer's shape differs from the pinned one. */
export function readRemountablePanel(renderer: unknown): RemountablePanel {
    const panel = (renderer ?? {}) as PanelRendererShape;
    const { _render: render, _destroy: destroy } = panel;
    if (typeof render !== "function") {
        throw shapeChanged("`propertiesPanel._render` to be a function");
    }
    if (typeof destroy !== "function") {
        throw shapeChanged("`propertiesPanel._destroy` to be a function");
    }
    if (!("_layoutConfig" in panel)) {
        throw shapeChanged("`propertiesPanel._layoutConfig` to be an own field");
    }
    return {
        keepLayout: (layout) => {
            panel._layoutConfig = layout;
        },
        remount: (element) => {
            destroy.call(panel);
            render.call(panel, element);
        },
        unmount: () => destroy.call(panel),
    };
}
