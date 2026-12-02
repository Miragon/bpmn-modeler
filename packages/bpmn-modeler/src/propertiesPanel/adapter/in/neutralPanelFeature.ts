// Deep imports: the library's root entry also imports the panel's stylesheet, and the
// viewer entry imports no CSS. The designer loads that sheet through its own import.
import NeutralPropertiesProviderModule from "@miragon/bpmn-modeler-properties-panel/provider/index";
import PropertiesPanelModule from "@miragon/bpmn-modeler-properties-panel/render/index";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";

/**
 * @experimental The panel of a surface without an engine: the forked renderer
 * with the plain-BPMN groups. An engine feature brings its own panel instead,
 * and its providers render only in that one.
 */
export function neutralPanel(): BpmnFeature {
    return {
        id: "neutralPanel",
        modules: [PropertiesPanelModule, NeutralPropertiesProviderModule],
        // Its parent comes from `propertiesPanel()`; this marker is how to tell it is there.
        requires: ["propertiesPanelRoot"],
    };
}
