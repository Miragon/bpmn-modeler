// The root entry, not deep imports as the sibling feature has: it also imports the panel's
// stylesheet, which the designer's bundles have always loaded through this import.
import {
    NeutralPropertiesProviderModule,
    PropertiesPanelModule,
} from "@miragon/bpmn-modeler-properties-panel";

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
    };
}
