import type {
    ImportXMLError,
    ImportXMLResult,
    SaveSVGResult,
    SaveXMLOptions,
    SaveXMLResult,
} from "bpmn-js/lib/BaseViewer";
import { formatErrors, unreadableText } from "@miragon/bpmn-modeler-types/domain";

import type { DiagramTextVerdict } from "../domain/diagramTextVerdict";
import type { ParsedDiagram, ParsingModdle } from "../port/diagramTextGuard";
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

type DiagramVerdict = DiagramTextVerdict<ParsedDiagram>;

/** The kernel's one import of a text, and the guard it asks first. */
export interface ImportDiagram {
    /**
     * @param inspected The guard's verdict on exactly `xml`, when the caller asked it
     *   already; the import then parses nothing again.
     */
    (
        importer: DiagramXmlImporter,
        xml: string,
        inspected?: DiagramVerdict,
    ): Promise<ImportXMLResult>;
    /** The guard's verdict on `xml`, parsed by the importer's own moddle. */
    inspect(importer: DiagramXmlImporter, xml: string): Promise<DiagramVerdict>;
}

/**
 * The kernel's one import of a text: the import guard first, so a text bpmn-js
 * cannot draw is rejected before it clears the canvas, then bpmn-js's import of
 * the guard's parse. A rejection is marked as a text the editor cannot read;
 * any other failure, such as `NoModelerError`, is rethrown unchanged.
 * @param reportError Hears, once each, that bpmn-js no longer works as the guard assumes.
 */
export function createDiagramImport(reportError: (error: unknown) => void): ImportDiagram {
    const reportOnce = onceEach(reportError);
    const inspect = (importer: DiagramXmlImporter, xml: string): Promise<DiagramVerdict> => {
        const moddle = importer.get<ParsingModdle>("moddle");
        const guard = new KernelDiagramTextGuard(moddle, (error) => reportOnce("unchecked", error));
        return guard.inspect(xml);
    };
    const importDiagram = async (
        importer: DiagramXmlImporter,
        xml: string,
        inspected?: DiagramVerdict,
    ): Promise<ImportXMLResult> => {
        const verdict = inspected ?? (await inspect(importer, xml));
        if (verdict.kind === "rejected") {
            throw verdict.error;
        }
        try {
            const { result, parse } = await importWithParsedText(
                importer.get<ParsingModdle>("moddle"),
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
    return Object.assign(importDiagram, { inspect });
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
    return unreadableText(`${importError.message}${formatErrors(importError.warnings)}`, error);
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
