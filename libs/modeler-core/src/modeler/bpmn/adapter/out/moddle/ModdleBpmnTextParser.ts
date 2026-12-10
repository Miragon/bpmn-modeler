import {
    type BpmnModdleFactory,
    type ExecutionEngine,
    loadBpmnModdle,
    loadExecutionPackage,
} from "@miragon/bpmn-modeler-diff";
import type { DetectedEngine, Engine } from "@miragon/bpmn-modeler-types";

import type { BpmnTextParse } from "../../../domain/mergedBpmnAdmission";
import type { BpmnTextParserPort } from "../../../port/bpmnPorts";

type BpmnModdle = ReturnType<BpmnModdleFactory>;

// The descriptor the webview's modeler loads for each engine; a diagram without one gets none.
const EXECUTION_PACKAGE: Record<Engine, ExecutionEngine> = { c7: "camunda", c8: "zeebe" };

async function createModdle(engine: DetectedEngine): Promise<BpmnModdle> {
    const createBpmnModdle = await loadBpmnModdle();
    if (!engine) return createBpmnModdle();
    const { prefix, descriptor } = await loadExecutionPackage(EXECUTION_PACKAGE[engine]);
    return createBpmnModdle({ [prefix]: descriptor });
}

/** bpmn-moddle on the host, one instance per engine, built on first use. */
export class ModdleBpmnTextParser implements BpmnTextParserPort {
    private readonly moddles = new Map<DetectedEngine, Promise<BpmnModdle>>();

    async parse(text: string, engine: DetectedEngine): Promise<BpmnTextParse> {
        const moddle = await this.moddleFor(engine);
        try {
            const { warnings = [] } = await moddle.fromXML(text);
            return {
                kind: "parsed",
                warnings: warnings.map(({ message }) => message ?? "unnamed warning"),
            };
        } catch {
            return { kind: "rejected" };
        }
    }

    private moddleFor(engine: DetectedEngine): Promise<BpmnModdle> {
        let moddle = this.moddles.get(engine);
        if (!moddle) {
            moddle = createModdle(engine);
            this.moddles.set(engine, moddle);
        }
        return moddle;
    }
}
