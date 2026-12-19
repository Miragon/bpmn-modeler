import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import { DrilldownFitModule } from "./drilldownFitModule";

/** @experimental Fits a sub-process plane to the canvas the first time the user drills into it. */
export function drilldownFit(): BpmnFeature {
    return { id: "drilldownFit", modules: [DrilldownFitModule] };
}
