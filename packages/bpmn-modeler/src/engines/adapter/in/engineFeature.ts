import { type Engine, getLatestVersion, initialDiagram } from "@miragon/bpmn-modeler-types";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import { ENGINE_FEATURE_NAMES } from "../../../kernel/domain/engineNames";
import { DIAGRAM_TEMPLATE } from "../../../kernel/domain/kernelNames";
import {
    POPUP_MENU_ANNOTATION_OVERRIDES,
    type PopupMenuAnnotationOverrides,
} from "../../../kernel/domain/popupMenus";
import type { DiagramTemplate } from "../../../kernel/port/kernelServices";
import type { EngineModules } from "./engineModules";

/** @experimental What `camunda7` and `camunda8` take. */
export interface EngineFeatureOptions {
    /** Stamped into a new diagram; the engine's latest version without one. */
    readonly engineVersion?: string;
}

/** One engine feature: the factory's lazily loaded modules plus its id, engine stamp, popup-menu annotation overrides and engine name. */
export function engineFeature(
    id: string,
    engine: Engine,
    { modules, moddleExtensions, propertiesPanelDefaults }: EngineModules,
    overrides: PopupMenuAnnotationOverrides,
    { engineVersion }: EngineFeatureOptions,
): BpmnFeature {
    const version = engineVersion ?? getLatestVersion(engine);
    const template: DiagramTemplate = { newDiagramXml: () => initialDiagram(engine, version) };
    return {
        id,
        modules: [
            ...modules,
            { [DIAGRAM_TEMPLATE]: ["value", template] },
            { [POPUP_MENU_ANNOTATION_OVERRIDES]: ["value", overrides] },
            { [ENGINE_FEATURE_NAMES[engine]]: ["value", engine] },
        ],
        moddleExtensions,
        config: { propertiesPanel: propertiesPanelDefaults },
    };
}
