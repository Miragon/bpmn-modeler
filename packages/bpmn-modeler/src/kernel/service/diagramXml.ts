import type {
    ImportXMLError,
    ImportXMLResult,
    SaveSVGResult,
    SaveXMLOptions,
    SaveXMLResult,
} from "bpmn-js/lib/BaseViewer";
import { unreadableText } from "@miragon/bpmn-modeler-types/domain";

import { describeImportWarnings } from "../domain/diagramTextVerdict";
import { KernelDiagramTextGuard } from "./diagramTextGuard";
import { importWithParsedText, UpstreamShapeError } from "./upstreamInternals/importInternals";

interface DiagramXmlImporter {
    importXML(xml: string): Promise<ImportXMLResult>;
    get<T>(name: "moddle"): T;
}

interface DiagramXmlExporter {
    saveXML(options: SaveXMLOptions): Promise<SaveXMLResult>;
}

interface DiagramSvgExporter {
    saveSVG(): Promise<SaveSVGResult>;
}

export type ImportDiagram = (importer: DiagramXmlImporter, xml: string) => Promise<ImportXMLResult>;

/**
 * The kernel's one import of a text: the import guard first, so a text bpmn-js
 * cannot draw is rejected before it clears the canvas, then bpmn-js's import of
 * the guard's parse. A rejection is marked as a text the editor cannot read;
 * any other failure, such as `NoModelerError`, is rethrown unchanged.
 * @param reportError Hears, once each, that bpmn-js no longer works as the guard assumes.
 */
export function createDiagramImport(reportError: (error: unknown) => void): ImportDiagram {
    const reportOnce = onceEach(reportError);
    return async (importer, xml) => {
        const moddle = importer.get<ParsingModdle>("moddle");
        const guard = new KernelDiagramTextGuard(moddle, (error) => reportOnce("unchecked", error));
        const verdict = await guard.inspect(xml);
        if (verdict.kind === "rejected") {
            throw verdict.error;
        }
        try {
            const { result, parse } = await importWithParsedText(
                moddle,
                (text) => importer.importXML(text),
                verdict.xml,
                verdict.parsed,
            );
            if (parse === "notAsked") {
                reportOnce(
                    "parsedTwice",
                    new UpstreamShapeError("importXML to parse through moddle.fromXML at once"),
                );
            }
            return result;
        } catch (error: unknown) {
            throw toImportError(error);
        }
    };
}

interface ParsingModdle {
    fromXML(xml: string, type: string): Promise<unknown>;
}

function onceEach(report: (error: unknown) => void): (key: string, error: unknown) => void {
    const reported = new Set<string>();
    return (key, error) => {
        if (reported.has(key)) return;
        reported.add(key);
        report(error);
    };
}

// What the guard cannot see: a listener of bpmn-js's import events that throws,
// or a text such a listener rewrote.
function toImportError(error: unknown): unknown {
    // An empty warnings array is truthy too, so every bpmn-js import failure is wrapped.
    if (!(error as Partial<ImportXMLError>).warnings) {
        return error;
    }
    const importError = error as ImportXMLError;
    return unreadableText(
        `${importError.message}${describeImportWarnings(importError.warnings)}`,
        error,
    );
}

export async function exportFormattedXml(exporter: DiagramXmlExporter): Promise<string> {
    const { xml } = await exporter.saveXML({ format: true });
    // bpmn-js rejects on failure, so a resolved export always carries the XML.
    return xml!;
}

export async function exportSvg(exporter: DiagramSvgExporter): Promise<string> {
    const { svg } = await exporter.saveSVG();
    return svg;
}
