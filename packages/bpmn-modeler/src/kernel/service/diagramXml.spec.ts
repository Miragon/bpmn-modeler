import { describe, expect, it, vi } from "vitest";
import { isUnreadableText, NoModelerError } from "@miragon/bpmn-modeler-types";

import { BpmnModdle } from "bpmn-moddle";
import type { ImportXMLResult } from "bpmn-js/lib/BaseViewer";
import { importBpmnDiagram } from "bpmn-js/lib/import/Importer";

import { createDiagramImport, exportFormattedXml, exportSvg } from "./diagramXml";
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

const WITHOUT_DIAGRAM = VALID.replace(/\s*<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/, "");

/** An importer that parses as bpmn-js's `importXML` does, through its own moddle, before its first await. */
function fakeImporter(importXML?: (xml: string) => Promise<ImportXMLResult>) {
    const moddle = BpmnModdle() as unknown as {
        fromXML(xml: string, type: string): Promise<{ warnings: unknown[] }>;
    };
    const parse = vi.spyOn(moddle, "fromXML");
    const importer = {
        get: <T>() => moddle as T,
        importXML: vi.fn(
            importXML ??
                (async (xml: string) => {
                    const { warnings } = await moddle.fromXML(xml, "bpmn:Definitions");
                    return { warnings: warnings as unknown as string[] };
                }),
        ),
    };
    return { importer, moddle, parse };
}

describe("createDiagramImport", () => {
    it("imports an accepted text from the guard's one parse", async () => {
        const { importer, parse } = fakeImporter();
        const reportError = vi.fn();

        await expect(createDiagramImport(reportError)(importer, VALID)).resolves.toEqual({
            warnings: [],
        });
        expect(importer.importXML).toHaveBeenCalledWith(VALID);
        expect(parse).toHaveBeenCalledTimes(1);
        expect(reportError).not.toHaveBeenCalled();
    });

    it("puts the moddle's own fromXML back after the import", async () => {
        const { importer, moddle, parse } = fakeImporter();

        await createDiagramImport(vi.fn())(importer, VALID);

        expect(moddle.fromXML).toBe(parse);
    });

    it.each([
        { name: "a text the parser rejects", xml: "<not-bpmn/>" },
        {
            name: "a text cut inside a tag",
            xml: VALID.slice(0, VALID.indexOf("<bpmn:startEvent") + 8),
        },
        { name: "a text without a diagram", xml: WITHOUT_DIAGRAM },
        { name: "an empty text", xml: "" },
    ])("rejects $name without importing it", async ({ xml }) => {
        const { importer } = fakeImporter();

        const rejection = await createDiagramImport(vi.fn())(importer, xml).catch((error) => error);

        expect(isUnreadableText(rejection)).toBe(true);
        expect((rejection as Error).cause).toHaveProperty("warnings", expect.any(Array));
        expect(importer.importXML).not.toHaveBeenCalled();
    });

    it("parses again, unreported, a text a parse listener rewrote", async () => {
        const { importer, moddle, parse } = fakeImporter(async () => {
            await moddle.fromXML(VALID.replace('Start_1"', 'Start_2"'), "bpmn:Definitions");
            return { warnings: [] };
        });
        const reportError = vi.fn();

        await createDiagramImport(reportError)(importer, VALID);

        expect(parse).toHaveBeenCalledTimes(2);
        expect(reportError).not.toHaveBeenCalled();
    });

    it("reports once that the import no longer parses through the moddle at once", async () => {
        const { importer, moddle } = fakeImporter(async (xml) => {
            await Promise.resolve();
            await moddle.fromXML(xml, "bpmn:Definitions");
            return { warnings: [] };
        });
        const reportError = vi.fn();
        const importDiagram = createDiagramImport(reportError);

        await importDiagram(importer, VALID);
        await importDiagram(importer, VALID);

        expect(reportError).toHaveBeenCalledTimes(1);
        expect(reportError.mock.calls[0][0]).toBeInstanceOf(UpstreamShapeError);
    });

    it("imports a text whose dry run broke and reports it once", async () => {
        const askForAnotherService: typeof importBpmnDiagram = async (diagram) => {
            diagram.get("elementRegistry");
            return { warnings: [] };
        };
        vi.mocked(importBpmnDiagram)
            .mockImplementationOnce(askForAnotherService)
            .mockImplementationOnce(askForAnotherService);
        const { importer } = fakeImporter();
        const reportError = vi.fn();
        const importDiagram = createDiagramImport(reportError);

        await importDiagram(importer, VALID);
        await importDiagram(importer, VALID);

        expect(importer.importXML).toHaveBeenCalledTimes(2);
        expect(reportError).toHaveBeenCalledTimes(1);
        expect(reportError.mock.calls[0][0]).toBeInstanceOf(UpstreamShapeError);
    });

    it("names each warning of a failure after the guard and keeps the failure as cause", async () => {
        const failure = Object.assign(new Error("bad"), {
            warnings: [{ message: "unresolved reference <A>" }, "w2"],
        });
        const { importer } = fakeImporter(() => Promise.reject(failure));

        const rejection = await createDiagramImport(vi.fn())(importer, VALID).catch(
            (error) => error,
        );

        expect((rejection as Error).message).toBe("bad\n- unresolved reference <A>\n- w2");
        expect((rejection as Error).cause).toBe(failure);
        expect(isUnreadableText(rejection)).toBe(true);
    });

    it("rethrows a failure without warnings unchanged", async () => {
        const failure = new NoModelerError();
        const { importer } = fakeImporter(() => Promise.reject(failure));

        await expect(createDiagramImport(vi.fn())(importer, VALID)).rejects.toBe(failure);
    });
});

describe("exportFormattedXml", () => {
    it("requests formatted XML and returns it", async () => {
        const saveXML = vi.fn().mockResolvedValue({ xml: "<x/>" });

        await expect(exportFormattedXml({ saveXML })).resolves.toBe("<x/>");
        expect(saveXML).toHaveBeenCalledWith({ format: true });
    });

    it("rethrows the exporter's rejection unchanged", async () => {
        const failure = new Error("no definitions loaded");
        const saveXML = vi.fn().mockRejectedValue(failure);

        await expect(exportFormattedXml({ saveXML })).rejects.toBe(failure);
    });
});

describe("exportSvg", () => {
    it("returns the rendered SVG", async () => {
        const saveSVG = vi.fn().mockResolvedValue({ svg: "<svg/>" });

        await expect(exportSvg({ saveSVG })).resolves.toBe("<svg/>");
    });
});
