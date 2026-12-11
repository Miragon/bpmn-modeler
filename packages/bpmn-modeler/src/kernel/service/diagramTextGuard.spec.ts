import { BpmnModdle } from "bpmn-moddle";
import { importBpmnDiagram } from "bpmn-js/lib/import/Importer";
import { describe, expect, it, vi } from "vitest";

import { KernelDiagramTextGuard } from "./diagramTextGuard";
import { UpstreamShapeError } from "./upstreamInternals/importInternals";

vi.mock(import("bpmn-js/lib/import/Importer"), async (importOriginal) => {
    const upstream = await importOriginal();
    return { importBpmnDiagram: vi.fn(upstream.importBpmnDiagram) };
});

const VALID = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1"><bpmn:startEvent id="Start_1" /></bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Start_1_di" bpmnElement="Start_1"><dc:Bounds x="0" y="0" width="36" height="36" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;

type ImportBpmnDiagram = typeof importBpmnDiagram;

function guardWith(walk: ImportBpmnDiagram) {
    vi.mocked(importBpmnDiagram).mockImplementationOnce(walk);
    const onUnchecked = vi.fn();
    const moddle = BpmnModdle() as unknown as ConstructorParameters<
        typeof KernelDiagramTextGuard
    >[0];
    return { guard: new KernelDiagramTextGuard(moddle, onUnchecked), onUnchecked };
}

describe("the import guard when its dry run breaks", () => {
    it("accepts the text unchecked and reports why, when bpmn-js asks for another service", async () => {
        const { guard, onUnchecked } = guardWith(async (diagram) => {
            diagram.get("elementRegistry");
            return { warnings: [] };
        });

        await expect(guard.inspect(VALID)).resolves.toMatchObject({ kind: "accepted", xml: VALID });
        expect(onUnchecked).toHaveBeenCalledOnce();
        expect(onUnchecked.mock.calls[0][0]).toBeInstanceOf(UpstreamShapeError);
    });

    it("accepts the text unchecked when the stand-in fails in any other way", async () => {
        const failure = new TypeError("importer.addRoot is not a function");
        const { guard, onUnchecked } = guardWith(() => Promise.reject(failure));

        await expect(guard.inspect(VALID)).resolves.toMatchObject({ kind: "accepted" });
        expect(onUnchecked).toHaveBeenCalledWith(failure);
    });

    it("still rejects a text bpmn-js's structural checks reject", async () => {
        const { guard, onUnchecked } = guardWith(() =>
            Promise.reject(Object.assign(new Error("no diagram to display"), { warnings: [] })),
        );

        await expect(guard.inspect(VALID)).resolves.toMatchObject({
            kind: "rejected",
            stage: "nothingToDraw",
        });
        expect(onUnchecked).not.toHaveBeenCalled();
    });
});
