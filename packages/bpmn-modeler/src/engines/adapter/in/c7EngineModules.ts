import camundaModdle from "camunda-bpmn-moddle/resources/camunda.json";
import CamundaPlatformBehaviorsModule from "camunda-bpmn-js-behaviors/lib/camunda-platform";
import {
    BpmnPropertiesProviderModule,
    CamundaPlatformPropertiesProviderModule,
    CamundaPlatformTooltipProvider,
} from "bpmn-js-properties-panel";
import { CamundaVariableResolverModule } from "@bpmn-io/variable-resolver";
import ColorPickerModule from "bpmn-js-color-picker";

import type { EngineModules } from "./engineModules";
import { ExternalTaskErrorDefinitionsModule } from "./externalTaskErrorDefinitions";
import { UpstreamPropertiesPanelModule } from "./upstreamPanel";
import { VariableResolverPatchModule } from "./variableResolverPatch";

const C7_PROPERTIES_PANEL_DEFAULTS = { tooltip: CamundaPlatformTooltipProvider };

export const c7EngineModules: EngineModules = {
    modules: [
        UpstreamPropertiesPanelModule,
        BpmnPropertiesProviderModule,
        CamundaPlatformBehaviorsModule,
        ExternalTaskErrorDefinitionsModule,
        CamundaPlatformPropertiesProviderModule,
        ColorPickerModule,
        CamundaVariableResolverModule,
        VariableResolverPatchModule,
    ],
    moddleExtensions: { camunda: camundaModdle as object },
    propertiesPanelDefaults: C7_PROPERTIES_PANEL_DEFAULTS,
};
