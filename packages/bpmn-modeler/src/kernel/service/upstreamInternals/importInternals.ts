import { importBpmnDiagram } from "bpmn-js/lib/import/Importer";

import type { ParsingModdle } from "../../port/diagramTextGuard";

/**
 * Typed adapter around two undocumented bpmn-js 18 behaviours the import guard
 * builds on: `importBpmnDiagram` reads only `bpmnImporter`, `eventBus` and
 * `canvas` from the diagram it draws into and ends by finding its root by id,
 * and `importXML` parses through the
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

interface FlowNode {
    lanes?: unknown[];
}

interface LaneSet {
    readonly lanes?: readonly {
        readonly flowNodeRef?: readonly (FlowNode | undefined)[];
        readonly childLaneSet?: LaneSet;
    }[];
}

interface FlowElementsContainer {
    readonly laneSets?: readonly LaneSet[];
    readonly flowElements?: readonly FlowElementsContainer[];
}

interface Definitions {
    readonly rootElements?: readonly FlowElementsContainer[];
    readonly diagrams?: readonly { readonly plane?: Plane }[];
}

interface ModdleElement {
    readonly id?: string;
    readonly $type: string;
    $instanceOf(type: string): boolean;
}

/** One element bpmn-js's import adds to the canvas, with the DI it draws it from. */
export interface ImportStep {
    readonly semantic: ModdleElement;
    readonly di: ModdleElement;
}

/** What bpmn-js's structural checks say of parsed definitions, run without a canvas. */
export type DryRun =
    | { readonly kind: "drawable" }
    | { readonly kind: "nothingToDraw"; readonly error: Error; readonly warnings: unknown[] }
    /** The dry run itself broke; the text is not known to be unreadable. */
    | { readonly kind: "unchecked"; readonly error: unknown };

const noop = (): undefined => undefined;

/**
 * Stands in for the services `importBpmnDiagram` reads. It keeps the roots it
 * adds by id, as the canvas does, so the import's closing root lookup fails here
 * when it would fail on the canvas: on a root whose id is missing, empty or taken.
 */
function standInDiagram(
    asked: string[],
    onAdd: (step: ImportStep) => void,
): { get(name: string): unknown } {
    const roots = new Map<string, object>();
    const addRoot = (id: string | undefined): object => {
        const root = {};
        if (!id) return root;
        if (roots.has(id)) throw new Error(`element <${id}> already exists`);
        roots.set(id, root);
        return root;
    };
    const services: Record<(typeof DRY_RUN_SERVICES)[number], unknown> = {
        bpmnImporter: {
            add(semantic: ModdleElement, di: ModdleElement | undefined, parent?: object): object {
                if (di) onAdd({ semantic, di });
                if (di?.$instanceOf("bpmndi:BPMNPlane")) {
                    return addRoot(
                        semantic.$instanceOf("bpmn:SubProcess")
                            ? `${semantic.id}_plane`
                            : semantic.id,
                    );
                }
                // A root whose DI is no plane: bpmn-js draws it as a shape, and it has
                // no shape for a process or a collaboration. Inside the walk, a child
                // without a parent only adds a warning.
                if (!parent) throw new Error(`no plane to draw ${semantic.id} on`);
                return {};
            },
        },
        eventBus: { fire: noop },
        canvas: {
            findRoot: (id: unknown) => (typeof id === "string" ? roots.get(id) : undefined),
            setRootElement(root: unknown): void {
                if (!root) throw new Error("rootElement required");
            },
        },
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

function* laneSetsIn(container: FlowElementsContainer): Generator<LaneSet> {
    yield* container.laneSets ?? [];
    for (const child of container.flowElements ?? []) yield* laneSetsIn(child);
}

function* flowNodesIn(laneSet: LaneSet | undefined): Generator<FlowNode | undefined> {
    for (const lane of laneSet?.lanes ?? []) {
        yield* lane.flowNodeRef ?? [];
        yield* flowNodesIn(lane.childLaneSet);
    }
}

/** How many lanes each flow node a lane names lists, before the walk wires the lanes in. */
function laneCountsOf(definitions: Definitions | undefined): Map<FlowNode, number> {
    const counts = new Map<FlowNode, number>();
    for (const laneSet of (definitions?.rootElements ?? []).flatMap((root) => [
        ...laneSetsIn(root),
    ])) {
        for (const flowNode of flowNodesIn(laneSet)) {
            if (flowNode && !counts.has(flowNode))
                counts.set(flowNode, flowNode.lanes?.length ?? 0);
        }
    }
    return counts;
}

/** Notes what bpmn-js's walk fills in `definitions`, and returns its undo. */
function walkFillsOf(definitions: Definitions | undefined): () => void {
    const planes = (definitions?.diagrams ?? [])
        .map((diagram) => diagram.plane)
        .filter((plane): plane is Plane => !!plane && !plane.bpmnElement);
    const laneCounts = laneCountsOf(definitions);
    return () => {
        for (const plane of planes) plane.bpmnElement = undefined;
        for (const [flowNode, count] of laneCounts) {
            if (flowNode.lanes) flowNode.lanes.length = count;
        }
    };
}

/**
 * Walks `definitions` as bpmn-js's import would, drawing nothing. The walk
 * fills a missing `plane.bpmnElement` and adds each lane to its flow nodes'
 * `lanes`; both are undone, so the real import does them once and still logs
 * its correction.
 * @param asked Collects the service names the walk asked for.
 * @param onAdd Hears each element the import would add, in its order.
 */
export async function dryRunImport(
    definitions: unknown,
    asked: string[] = [],
    onAdd: (step: ImportStep) => void = noop,
): Promise<DryRun> {
    const undoWalkFills = walkFillsOf(definitions as Definitions | undefined);
    try {
        await importBpmnDiagram(standInDiagram(asked, onAdd) as never, definitions as never);
        return { kind: "drawable" };
    } catch (error) {
        if (isStructuralRejection(error)) {
            return { kind: "nothingToDraw", error, warnings: error.warnings ?? [] };
        }
        return { kind: "unchecked", error };
    } finally {
        undoWalkFills();
    }
}

/**
 * The elements the import of `definitions` adds, in the order it adds them;
 * each parent draws its children, and each element lists its attachers and
 * connections, in that order. `undefined` when the walk stops.
 */
export async function importWalk(definitions: unknown): Promise<readonly ImportStep[] | undefined> {
    const steps: ImportStep[] = [];
    const dryRun = await dryRunImport(definitions, [], (step) => steps.push(step));
    return dryRun.kind === "drawable" ? steps : undefined;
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
