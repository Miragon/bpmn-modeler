import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import { C7_POPUP_MENU_ANNOTATIONS } from "../../domain/popupMenuAnnotationOverrides";
import { engineFeature, type EngineFeatureOptions } from "./engineFeature";

/**
 * @experimental Camunda 7: its moddle, behaviours and panel providers in the
 * upstream panel, the colour picker, variables, the annotation overrides and the
 * diagram `newDiagram` opens. Loaded on demand, so a page parses only its engine.
 */
export async function camunda7(options: EngineFeatureOptions = {}): Promise<BpmnFeature> {
    const { c7EngineModules } = await import("./c7EngineModules");
    return engineFeature("camunda7", "c7", c7EngineModules, C7_POPUP_MENU_ANNOTATIONS, options);
}
