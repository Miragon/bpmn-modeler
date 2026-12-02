import MinimapModule from "diagram-js-minimap";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";

/** @experimental */
export interface MinimapFeatureOptions {
    /** Whether the overview starts open; the minimap decides without one. */
    readonly open?: boolean;
}

/** @experimental The canvas overview. */
export function minimap({ open }: MinimapFeatureOptions = {}): BpmnFeature {
    return {
        id: "minimap",
        modules: [MinimapModule],
        ...(open !== undefined && { config: { minimap: { open } } }),
    };
}
