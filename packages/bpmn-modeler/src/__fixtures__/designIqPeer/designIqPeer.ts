import BpmnJsModeler from "bpmn-js/lib/Modeler";

import { stickyModdle } from "./bpmnSticky";
import { StickyElementFactory } from "./stickyFactory";
import { StickyOrdering } from "./stickyOrdering";
import { StickyPersistence } from "./stickyPersistence";

/*
 * A designIQ-like peer for the canvas patch specs, from the spike of #2983; its sticky files are
 * copied in part from design-iq under the MIT license in `LICENSE` beside them. designIQ's web editor
 * (design-iq@6c0882d apps/web/src/notations/bpmn-editor.ts:33-40) is a plain
 * bpmn-js Modeler with `moddleExtensions: { sticky }` and the sticky module;
 * it exports with `saveXML({ format: true })` (packages/live-client/src/bpmn-sync.ts:41).
 *
 * Kept from the sticky module: everything that touches the model or the
 * export (StickyPersistence with its saveXML.start hook and import.done
 * rebuild, the element factory, the ordering provider). Left out: renderer,
 * rules, palette, context pad, direct editing, copy-paste, resize preview,
 * group naming and the colour module; none of them listens to saveXML or
 * import (read, not run).
 */

/** design-iq packages/ui-kit/src/lib/tokens.ts:69, used by its textRenderer config. */
const FONT_SANS =
    '"Geist Variable", Geist, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

const designIqStickySubset = {
    __init__: ["stickyOrdering", "stickyPersistence"],
    elementFactory: ["type", StickyElementFactory],
    stickyOrdering: ["type", StickyOrdering],
    stickyPersistence: ["type", StickyPersistence],
};

export function createDesignIqPeer(container: HTMLElement): BpmnJsModeler {
    return new BpmnJsModeler({
        container,
        textRenderer: {
            defaultStyle: { fontFamily: FONT_SANS },
            externalStyle: { fontFamily: FONT_SANS },
        },
        additionalModules: [designIqStickySubset],
        moddleExtensions: { sticky: stickyModdle },
    });
}
