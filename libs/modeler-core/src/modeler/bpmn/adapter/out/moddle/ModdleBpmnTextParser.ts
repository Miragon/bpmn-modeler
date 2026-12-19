import {
    type BpmnModdleFactory,
    loadBpmnModdle,
    loadExecutionPackage,
} from "@miragon/bpmn-modeler-diff";
import { type DetectedEngine, ENGINE_NAMESPACE } from "@miragon/bpmn-modeler-types";

import type { BpmnTextParse } from "../../../domain/mergedBpmnAdmission";
import type { BpmnTextParserPort } from "../../../port/bpmnPorts";

type BpmnModdle = ReturnType<BpmnModdleFactory>;

async function createModdle(engine: DetectedEngine): Promise<BpmnModdle> {
    const createBpmnModdle = await loadBpmnModdle();
    // As the webview's modeler: a diagram without an engine gets no descriptor.
    if (!engine) return createBpmnModdle();
    const { prefix, descriptor } = await loadExecutionPackage(ENGINE_NAMESPACE[engine].prefix);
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
