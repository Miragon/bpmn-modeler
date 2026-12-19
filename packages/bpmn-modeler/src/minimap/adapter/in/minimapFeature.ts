import MinimapModule from "diagram-js-minimap";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import { MinimapToggleToolModule } from "./minimapToggleTool";

/** @experimental */
export interface MinimapFeatureOptions {
    /** Whether the overview starts open; the minimap decides without one. */
    readonly open?: boolean;
}

/** @experimental The canvas overview, its toggle in the view island. */
export function minimap({ open }: MinimapFeatureOptions = {}): BpmnFeature {
    return {
        id: "minimap",
        modules: [MinimapModule, MinimapToggleToolModule],
        ...(open !== undefined && { config: { minimap: { open } } }),
    };
}
