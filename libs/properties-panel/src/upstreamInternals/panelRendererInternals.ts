import { render } from "@bpmn-io/properties-panel/preact";

/**
 * Typed adapter around the private members the fork's renderer shares with
 * bpmn-js-properties-panel 5.65's: `_layoutConfig` is the layout the next mount
 * opens with, `_container` holds the drawn panel, `_render` mounts it and
 * `_destroy` tears the renderer down. The upstream `_destroy` also removes the
 * renderer's own selection, element, import and layout listeners, so a remount
 * unmounts the drawn panel itself and keeps them. Neither renderer offers these
 * publicly. A shape change throws a located error here, and the upstream-shape
 * test pins the installed renderer.
 */

/** A properties panel that can be drawn again from scratch. */
export interface RemountablePanel {
    /** The element the panel is drawn in. */
    readonly container: HTMLElement;
    /** The layout the next mount opens with. */
    keepLayout(layout: unknown): void;
    remount(element: unknown): void;
    unmount(): void;
}

interface PanelRendererShape {
    _layoutConfig?: unknown;
    readonly _container?: unknown;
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
    const { _render: renderPanel, _destroy: destroy, _container: container } = panel;
    if (typeof renderPanel !== "function") {
        throw shapeChanged("`propertiesPanel._render` to be a function");
    }
    if (typeof destroy !== "function") {
        throw shapeChanged("`propertiesPanel._destroy` to be a function");
    }
    if (!("_layoutConfig" in panel)) {
        throw shapeChanged("`propertiesPanel._layoutConfig` to be an own field");
    }
    if (!(container instanceof HTMLElement)) {
        throw shapeChanged("`propertiesPanel._container` to be an element");
    }
    return {
        container,
        keepLayout: (layout) => {
            panel._layoutConfig = layout;
        },
        remount: (element) => {
            render(null, container);
            renderPanel.call(panel, element);
        },
        unmount: () => destroy.call(panel),
    };
}
