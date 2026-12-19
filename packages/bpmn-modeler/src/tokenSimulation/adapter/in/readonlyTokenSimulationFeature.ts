import TokenSimulationViewerModule from "bpmn-js-token-simulation/lib/viewer";

import type { BpmnFeature } from "../../../kernel/domain/bpmnFeature";
import { SimulateIslandModule } from "./simulateIsland";
import { SimulationControlsModule } from "./simulationControls";

/** @experimental Token simulation on a readonly surface: its viewer build needs no modeling service. */
export function readonlyTokenSimulation(): BpmnFeature {
    return {
        id: "tokenSimulation",
        modules: [TokenSimulationViewerModule, SimulateIslandModule, SimulationControlsModule],
    };
}
