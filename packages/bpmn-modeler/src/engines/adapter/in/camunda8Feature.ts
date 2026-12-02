import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import { C8_POPUP_MENU_ANNOTATIONS } from "../../domain/popupMenuAnnotationOverrides";
import { engineFeature, type EngineFeatureOptions } from "./engineFeature";

/** @experimental Camunda 8, as `camunda7`, with example data. */
export async function camunda8(options: EngineFeatureOptions = {}): Promise<BpmnFeature> {
    const { c8EngineModules } = await import("./c8EngineModules");
    return engineFeature("camunda8", "c8", c8EngineModules, C8_POPUP_MENU_ANNOTATIONS, options);
}
