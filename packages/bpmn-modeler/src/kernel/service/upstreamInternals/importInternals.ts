import { importBpmnDiagram } from "bpmn-js/lib/import/Importer";

/**
 * Typed adapter around two undocumented bpmn-js 18 behaviours the import guard
 * builds on: `importBpmnDiagram` reads only `bpmnImporter`, `eventBus` and
 * `canvas` from the diagram it draws into, and `importXML` parses through the
 * `moddle` service in its first synchronous segment. A shape change falls back
 * to a correct but slower path, which the kernel reports; the upstream-shape
 * test pins both.
 */

export const DRY_RUN_SERVICES = ["bpmnImporter", "eventBus", "canvas"] as const;

/** bpmn-js asked for more than the guard's dry run provides. */
export class UpstreamShapeError extends Error {
    constructor(expected: string) {
        super(
            `bpmn-js import internal shape changed: expected ${expected}. ` +
                "Update the kernel's importInternals.ts and its shape test.",
        );
    }
}

interface Plane {
    bpmnElement?: unknown;
}

interface Definitions {
    readonly diagrams?: readonly { readonly plane?: Plane }[];
}

/** What bpmn-js's structural checks say of parsed definitions, run without a canvas. */
export type DryRun =
    | { readonly kind: "drawable" }
    | { readonly kind: "nothingToDraw"; readonly error: Error; readonly warnings: unknown[] }
    /** The dry run itself broke; the text is not known to be unreadable. */
    | { readonly kind: "unchecked"; readonly error: unknown };

const noop = (): undefined => undefined;

function standInDiagram(asked: string[]): { get(name: string): unknown } {
    const services: Record<(typeof DRY_RUN_SERVICES)[number], unknown> = {
        bpmnImporter: { add: () => ({}) },
        eventBus: { fire: noop },
        canvas: { setRootElement: noop, findRoot: noop },
    };
    return {
        get(name: string): unknown {
            asked.push(name);
            if (!(name in services)) {
                throw new UpstreamShapeError(
                    `importBpmnDiagram to read only ${DRY_RUN_SERVICES.join(", ")}, not ${name}`,
                );
            }
            return services[name as keyof typeof services];
        },
    };
}

// The structural checks throw a plain Error; anything else is the stand-in failing.
function isStructuralRejection(error: unknown): error is Error & { warnings?: unknown[] } {
    return error instanceof Error && Object.getPrototypeOf(error) === Error.prototype;
}

/**
 * Walks `definitions` as bpmn-js's import would, drawing nothing. The walk
 * fills a missing `plane.bpmnElement`; that is undone, so the real import
 * still logs its correction.
 * @param asked Collects the service names the walk asked for.
 */
export async function dryRunImport(definitions: unknown, asked: string[] = []): Promise<DryRun> {
    const planes = ((definitions as Definitions | undefined)?.diagrams ?? [])
        .map((diagram) => diagram.plane)
        .filter((plane): plane is Plane => !!plane && !plane.bpmnElement);
    try {
        await importBpmnDiagram(standInDiagram(asked) as never, definitions as never);
        return { kind: "drawable" };
    } catch (error) {
        if (isStructuralRejection(error)) {
            return { kind: "nothingToDraw", error, warnings: error.warnings ?? [] };
        }
        return { kind: "unchecked", error };
    } finally {
        for (const plane of planes) plane.bpmnElement = undefined;
    }
}

interface ParsingModdle {
    fromXML(xml: string, ...rest: unknown[]): Promise<unknown>;
}

/** How the import read its text: from the guard's parse, by parsing a text a listener rewrote, or not through `moddle` at all. */
export type ImportParse = "handedOver" | "rewrittenText" | "notAsked";

/**
 * Runs `importXML(xml)` with `moddle.fromXML` answering, once, with `parsed`
 * for exactly `xml`, so the import keeps all its events and error shaping and
 * parses nothing twice. The own `fromXML` is put back before anything is awaited.
 */
export async function importWithParsedText<R>(
    moddle: object,
    importXML: (xml: string) => Promise<R>,
    xml: string,
    parsed: unknown,
): Promise<{ readonly result: R; readonly parse: ImportParse }> {
    const target = moddle as ParsingModdle;
    const own = Object.getOwnPropertyDescriptor(moddle, "fromXML");
    const parseAgain = target.fromXML;
    let parse: ImportParse = "notAsked";
    const handOver = (text: string, ...rest: unknown[]): Promise<unknown> => {
        if (parse === "notAsked" && text === xml) {
            parse = "handedOver";
            return Promise.resolve(parsed);
        }
        if (parse === "notAsked") parse = "rewrittenText";
        return parseAgain.call(moddle, text, ...rest);
    };
    Object.defineProperty(moddle, "fromXML", {
        value: handOver,
        configurable: true,
        writable: true,
    });
    let pending: Promise<R>;
    try {
        pending = importXML(xml);
    } finally {
        if (own) {
            Object.defineProperty(moddle, "fromXML", own);
        } else {
            delete (moddle as Partial<ParsingModdle>).fromXML;
        }
    }
    return { result: await pending, parse };
}
