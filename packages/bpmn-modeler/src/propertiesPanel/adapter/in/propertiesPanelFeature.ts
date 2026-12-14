// Deep imports: the library's root entry brings the forked panel, whose
// `propertiesPanel` would replace the engine feature's.
import { CustomGroupsModule } from "@miragon/bpmn-modeler-properties-panel/customGroups/CustomGroupsRegistry";
import { EditingLockPanelModule } from "@miragon/bpmn-modeler-properties-panel/editingLock/EditingLockProvider";
import { ModeFilterModule } from "@miragon/bpmn-modeler-properties-panel/modeFilter/ModeFilterProvider";
import { PanelListItemsCarryModule } from "@miragon/bpmn-modeler-properties-panel/viewState/panelListItemsCarry";
import type { EditableSurfaceMode } from "@miragon/bpmn-modeler-types/domain";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";

/** @experimental */
export interface PropertiesPanelFeatureOptions {
    readonly parent: HTMLElement;
    /** Where FEEL popups render; `parent` without one, so they never land on `document.body`. */
    readonly feelPopupContainer?: HTMLElement;
    /** The panel shows Design entries without one. */
    readonly mode?: EditableSurfaceMode;
}

/**
 * @experimental What every panel shares: where it renders, the mode filter, the
 * readonly state of the editing lock, the list items kept open across an import
 * and the custom groups. The panel itself comes from the engine feature.
 */
export function propertiesPanel({
    parent,
    feelPopupContainer = parent,
    mode,
}: PropertiesPanelFeatureOptions): BpmnFeature {
    return {
        id: "propertiesPanel",
        modules: [
            // Script controls look their panel up here, never in a sibling surface's.
            { propertiesPanelRoot: ["value", parent] },
            ModeFilterModule,
            EditingLockPanelModule,
            PanelListItemsCarryModule,
            CustomGroupsModule,
        ],
        config: { propertiesPanel: { parent, feelPopupContainer }, propertiesPanelMode: mode },
        requires: ["propertiesPanel"],
    };
}
