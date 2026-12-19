import {
    EDITING_LOCK_SERVICE,
    SURFACE_MODE_CHANGED as MODE_CHANGED_EVENT,
    SURFACE_MODE_SERVICE as MODE_SERVICE_NAME,
} from "@miragon/bpmn-modeler-types/domain";

import { DIAGRAM_RELOADS } from "./diagramReloadsName";
import { DIAGRAM_TEXT_GUARD } from "./diagramTextGuardName";
import { type KernelVocabulary, providedNames } from "./featureMerge";

/*
 * The nine DI names a feature may get from the kernel, and nothing beyond them,
 * plus the events that go with `surfaceMode` and `editingLock`. `surfaceMode`,
 * `editingLock`, `diagramTextGuard`, `diagramReloads`, `surfaceRoots`,
 * `bottomLeftCorner` and `bottomRightCorner` only the kernel provides; `debounceInput` and `diagramTemplate`
 * are slots a feature fills and the kernel reads.
 *
 * The library's two names are aliased only for the published entry, which needs
 * a declaration of its own to carry the tag. Kernel code reads the library's:
 * an alias it read would add a variable to every bundle.
 */

/** @experimental The surface's mode; only a surface built with a `mode` has it. */
export const SURFACE_MODE_SERVICE = MODE_SERVICE_NAME;

/** @experimental The eventBus event the kernel fires after `surfaceMode` changed. */
export const SURFACE_MODE_CHANGED = MODE_CHANGED_EVENT;

/** @experimental The canvas container, then the extra roots, known before construction. */
export const SURFACE_ROOTS = "surfaceRoots";

/** @experimental The panel input that still waits in its debounce. */
export const DEBOUNCE_INPUT = "debounceInput";

/** @experimental Optional: the XML `newDiagram` opens, asked before bpmn-js `createDiagram`. */
export const DIAGRAM_TEMPLATE = "diagramTemplate";

/** The canvas's bottom-left corner, a `CanvasCorner` features add their islands to. */
export const BOTTOM_LEFT_CORNER = "bottomLeftCorner";

/** The canvas's bottom-right view island, a `ViewIsland` features add their view tools to. */
export const BOTTOM_RIGHT_CORNER = "bottomRightCorner";

/** The names a feature may never provide. */
export const RESERVED_KERNEL_NAMES: readonly string[] = [
    MODE_SERVICE_NAME,
    EDITING_LOCK_SERVICE,
    DIAGRAM_TEXT_GUARD,
    DIAGRAM_RELOADS,
    SURFACE_ROOTS,
    BOTTOM_LEFT_CORNER,
    BOTTOM_RIGHT_CORNER,
];

/** The names the kernel's own modules register on a surface, and those it alone provides. */
export function kernelVocabularyOf(kernelModules: readonly unknown[]): KernelVocabulary {
    return { kernelNames: providedNames(kernelModules), reservedNames: RESERVED_KERNEL_NAMES };
}

export const BOTTOM_LEFT_CORNER_TEXTS = { label: "Canvas tools" } as const;
