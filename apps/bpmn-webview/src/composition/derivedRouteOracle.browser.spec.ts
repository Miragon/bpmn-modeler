import type { CrossingEditSides } from "@miragon/bpmn-modeler-shared";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type EventBus from "diagram-js/lib/core/EventBus";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

/**
 * Spike #3037 E3c: the oracle for a route the host derives. For a local and a
 * peer edit at the two ends of one flow (a move of each end, or a move of one
 * end and a bend of the flow), one real bpmn-js plays both edits one after the
 * other through `modeling`, as the pairs harness makes them, and exports the
 * flow; the host merges the two texts with `deriveRoutes` and its gate. Skipped
 * unless VITE_ROUTE_ORACLE=1. From the repository root:
 *
 *   VITE_ROUTE_ORACLE=1 corepack yarn vitest run --project bpmn-webview-browser \
 *     --silent=false apps/bpmn-webview/src/composition/derivedRouteOracle.browser.spec.ts
 *
 * - VITE_ROUTE_ORACLE_ONLY: a regex on `pairs-<model>` and `fuzz`; all when unset.
 * - VITE_ROUTE_ORACLE_FUZZ: the number of fuzz cases, 360 by default.
 * - VITE_ROUTE_ORACLE_SEED: the fuzz seed, 3037 by default.
 * - VITE_ROUTE_ORACLE_DUMP: `1` adds the three texts of each refused case.
 *
 * Each case logs one `ROUTE_ORACLE_RESULT {json}` line. The oracle order
 * (decision 2 of #3037, confirmed 2026-12-17): move × move plays the peer
 * first; move × bend and bend × move play the bend side first, then the move
 * (the bend side's route with the moved end re-laid), which is the peer first
 * where the page moved. Where the page bent and the peer moved, the line also
 * carries the literal peer-first order (`peerFirst`), for reference only.
 */

const ORACLE_ENABLED = import.meta.env.VITE_ROUTE_ORACLE === "1";
const ONLY = new RegExp(String(import.meta.env.VITE_ROUTE_ORACLE_ONLY ?? ""));
const FUZZ_CASES = Number(import.meta.env.VITE_ROUTE_ORACLE_FUZZ ?? 360);
const FUZZ_SEED = Number(import.meta.env.VITE_ROUTE_ORACLE_SEED ?? 3037);
const DUMP = import.meta.env.VITE_ROUTE_ORACLE_DUMP === "1";
const DERIVE_ROUTES = { deriveRoutes: true } as const;
const PIXEL_TOLERANCE = 1;

interface Point {
    x: number;
    y: number;
}

interface OracleElement {
    readonly id: string;
    readonly type: string;
    readonly x?: number;
    readonly y?: number;
    readonly width?: number;
    readonly height?: number;
    readonly waypoints?: Point[];
    readonly source?: OracleElement;
    readonly target?: OracleElement;
    readonly businessObject?: { $instanceOf?(type: string): boolean };
}

interface OracleModeling {
    moveElements(elements: OracleElement[], delta: Point): void;
    updateWaypoints(connection: OracleElement, waypoints: Point[]): void;
    createShape(shape: { type: string }, position: Point, parent: OracleElement): OracleElement;
    connect(source: OracleElement, target: OracleElement): OracleElement;
}

interface Saver {
    saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
    importXML(xml: string): Promise<unknown>;
}

/** An edit as the pairs harness makes it, or a fuzz case's own move or bend. */
type OracleEdit =
    | { readonly kind: "move"; readonly elementId: string; readonly delta: Point }
    | {
          readonly kind: "waypoint";
          readonly elementId: string;
          /** The harness's bend: the midpoint of the ends, `offset` down; else after `segment`. */
          readonly offset: number;
          readonly segment?: number;
      };

interface OracleCase {
    readonly name: string;
    readonly flowId: string;
    readonly cls: "move/move" | "move/waypoint" | "waypoint/move";
    readonly local: OracleEdit;
    readonly peer: OracleEdit;
}

async function loadOracle() {
    const [shared, gate, fixture, pairModels, webviewUnderTest, composition, rules, parser] =
        await Promise.all([
            import("@miragon/bpmn-modeler-shared"),
            import("../testing/mergedTextGate"),
            import("../__fixtures__/c7-order-process"),
            import("../__fixtures__/pairModels"),
            import("../testing/webviewUnderTest"),
            import("./bootstrap"),
            import("../../../../libs/modeler-core/src/modeler/bpmn/adapter/out/crossingEdit/BpmnCrossingEditRules"),
            import("../../../../libs/modeler-core/src/modeler/bpmn/adapter/out/moddle/ModdleBpmnTextParser"),
        ]);
    return {
        shared,
        admitMergedBpmn: gate.admitMergedBpmn,
        coreRules: new rules.BpmnCrossingEditRules(
            new parser.ModdleBpmnTextParser(),
            DERIVE_ROUTES,
        ),
        models: {
            small: fixture.C7_ORDER_PROCESS_XML,
            gateway: pairModels.GATEWAY_DETAILED_PAIRS_XML,
            lanes: pairModels.LANES_PAIRS_XML,
        } as Record<string, string>,
        WebviewUnderTest: webviewUnderTest.WebviewUnderTest,
        bootstrap: composition.bootstrap,
    };
}

let oracle: Awaited<ReturnType<typeof loadOracle>>;

/** Mulberry32: a small seeded generator, so a fuzz case reruns alike. */
function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function edgeRoutes(xml: string): Map<string, Point[]> {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const routes = new Map<string, Point[]>();
    for (const edge of parsed.getElementsByTagNameNS("*", "BPMNEdge")) {
        const points = [...edge.children]
            .filter((child) => child.localName === "waypoint")
            .map((child) => ({
                x: Number(child.getAttribute("x")),
                y: Number(child.getAttribute("y")),
            }));
        routes.set(edge.getAttribute("bpmnElement") ?? "", points);
    }
    return routes;
}

function shapeBounds(xml: string): Map<string, string> {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const bounds = new Map<string, string>();
    for (const shape of parsed.getElementsByTagNameNS("*", "BPMNShape")) {
        const box = [...shape.children].find((child) => child.localName === "Bounds");
        if (!box) continue;
        bounds.set(
            shape.getAttribute("bpmnElement") ?? "",
            ["x", "y", "width", "height"].map((name) => box.getAttribute(name)).join(","),
        );
    }
    return bounds;
}

function within(a: readonly Point[] | undefined, b: readonly Point[] | undefined): boolean {
    if (!a || !b || a.length !== b.length) return false;
    return a.every(
        (p, index) =>
            Math.abs(p.x - b[index].x) <= PIXEL_TOLERANCE &&
            Math.abs(p.y - b[index].y) <= PIXEL_TOLERANCE,
    );
}

/** FNV-1a of a text: two runs wrote the same merged text where their hashes agree. */
function textHash(text: string): string {
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index++) {
        hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
    }
    return `${text.length}:${hash.toString(16)}`;
}

const routeText = (points: readonly Point[] | undefined) =>
    points ? points.map(({ x, y }) => `${x},${y}`).join(" ") : "-";

interface Page {
    readonly registry: ElementRegistry;
    readonly modeling: OracleModeling;
    readonly saver: Saver;
    readonly root: () => OracleElement;
}

function makeEdit(page: Page, edit: OracleEdit): void {
    const element = page.registry.get(edit.elementId) as unknown as OracleElement;
    if (edit.kind === "move") {
        page.modeling.moveElements([element], edit.delta);
        return;
    }
    // The waypoint objects themselves, as BendpointMove keeps them, with the dockings behind the ends.
    const points = [...(element.waypoints ?? [])];
    if (edit.segment === undefined) {
        // The pairs harness's bend, on the route as it stands now.
        const [first, ...rest] = points;
        const last = rest.at(-1) ?? first;
        const bend = {
            x: Math.round((first.x + last.x) / 2),
            y: Math.round((first.y + last.y) / 2) + edit.offset,
        };
        page.modeling.updateWaypoints(element, [first, bend, ...rest]);
        return;
    }
    const segment = Math.min(edit.segment, points.length - 2);
    const [a, b] = [points[segment], points[segment + 1]];
    const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    const bend = {
        x: Math.round((a.x + b.x) / 2) + (horizontal ? 0 : edit.offset),
        y: Math.round((a.y + b.y) / 2) + (horizontal ? edit.offset : 0),
    };
    points.splice(segment + 1, 0, bend);
    page.modeling.updateWaypoints(element, points);
}

async function played(page: Page, base: string, edits: readonly OracleEdit[]): Promise<string> {
    await page.saver.importXML(base);
    for (const edit of edits) makeEdit(page, edit);
    return (await page.saver.saveXML({ format: true })).xml ?? "";
}

async function judge(page: Page, base: string, oracleCase: OracleCase) {
    const { local, peer, flowId, cls } = oracleCase;
    const theirs = await played(page, base, [peer]);
    const ours = await played(page, base, [local]);
    const peerFirst = await played(page, base, [peer, local]);
    const oracleText =
        cls === "waypoint/move" ? await played(page, base, [local, peer]) : peerFirst;
    const sides: CrossingEditSides = { base, ours, theirs };
    const plan = oracle.shared.crossingFlowRoutes(sides).find((route) => route.flowId === flowId);

    const today = oracle.shared.mergeCrossingEdit(sides);
    const todayVerdict =
        today.kind === "merged" ? oracle.admitMergedBpmn(today, sides) : today.kind;
    const merge = oracle.shared.mergeCrossingEdit(sides, DERIVE_ROUTES);
    const verdict = merge.kind === "merged" ? oracle.admitMergedBpmn(merge, sides) : merge.kind;
    const coreVerdict =
        merge.kind === "merged" ? await oracle.coreRules.admitMerged(merge, sides) : merge.kind;
    const merged = merge.kind === "merged" && verdict === "admitted" ? merge.text : undefined;

    const oracleRoute = edgeRoutes(oracleText).get(flowId);
    const mergedRoute = merged ? edgeRoutes(merged).get(flowId) : undefined;
    let outcome: "identical" | "refused" | "differs";
    if (!merged) outcome = "refused";
    else outcome = within(mergedRoute, oracleRoute) ? "identical" : "differs";
    // Everything but the flow: each other edge and every shape as the oracle has it.
    const otherEdgesSame =
        merged === undefined
            ? undefined
            : [...edgeRoutes(oracleText)].every(
                  ([id, points]) => id === flowId || within(edgeRoutes(merged).get(id), points),
              ) &&
              [...shapeBounds(oracleText)].every(
                  ([id, box]) => shapeBounds(merged).get(id) === box,
              );
    return {
        name: oracleCase.name,
        cls,
        flow: flowId,
        local: describeEdit(local),
        peer: describeEdit(peer),
        outcome,
        verdict,
        coreVerdict,
        mergeKind: merge.kind,
        mergedHash: merge.kind === "merged" ? textHash(merge.text) : undefined,
        today:
            todayVerdict === "admitted"
                ? classifyToday(today, sides, flowId)
                : `refused:${todayVerdict}`,
        plan: plan === undefined ? "none" : plan.route === undefined ? "notDerivable" : "derived",
        otherEdgesSame,
        oracle: routeText(oracleRoute),
        merged: routeText(mergedRoute),
        derived: routeText(plan?.route),
        theirs: routeText(edgeRoutes(theirs).get(flowId)),
        ours: routeText(edgeRoutes(ours).get(flowId)),
        ...(DUMP && outcome !== "identical" ? { texts: { base, ours, theirs } } : {}),
        ...(cls === "waypoint/move"
            ? {
                  peerFirst: routeText(edgeRoutes(peerFirst).get(flowId)),
                  peerFirstOutcome: !merged
                      ? "refused"
                      : within(mergedRoute, edgeRoutes(peerFirst).get(flowId))
                        ? "identical"
                        : "differs",
              }
            : {}),
    };
}

function classifyToday(
    today: ReturnType<typeof oracle.shared.mergeCrossingEdit>,
    sides: CrossingEditSides,
    flowId: string,
): string {
    if (today.kind !== "merged") return today.kind;
    const route = edgeRoutes(today.text).get(flowId);
    if (within(route, edgeRoutes(sides.ours).get(flowId))) return "merged:ours";
    if (within(route, edgeRoutes(sides.theirs).get(flowId))) return "merged:theirs";
    return "merged:neither";
}

function describeEdit(edit: OracleEdit): string {
    return edit.kind === "move"
        ? `move ${edit.elementId} ${edit.delta.x},${edit.delta.y}`
        : `waypoint ${edit.elementId} ${edit.segment ?? "mid"}${edit.offset >= 0 ? "+" : ""}${edit.offset}`;
}

async function bootPage(xml: string) {
    const webview = await oracle.WebviewUnderTest.boot(oracle.bootstrap, { xml });
    const { surface } = webview;
    surface.get<EventBus>("eventBus").on("localEdit.replay", () => false);
    const registry = surface.get<ElementRegistry>("elementRegistry");
    const page: Page = {
        registry,
        modeling: surface.get<OracleModeling>("modeling"),
        saver: surface.get<Saver>("bpmnjs"),
        root: () =>
            (registry.getAll() as unknown as OracleElement[]).find(
                (element) =>
                    element.businessObject?.$instanceOf?.("bpmn:Process") ||
                    element.businessObject?.$instanceOf?.("bpmn:Collaboration"),
            )!,
    };
    return { webview, page };
}

function tally(results: readonly { cls: string; outcome: string }[]) {
    const counts: Record<string, Record<string, number>> = {};
    for (const { cls, outcome } of results) {
        counts[cls] ??= {};
        counts[cls][outcome] = (counts[cls][outcome] ?? 0) + 1;
    }
    return counts;
}

describe.skipIf(!ORACLE_ENABLED)("a derived route against bpmn-js playing both edits", () => {
    beforeAll(async () => {
        oracle = await loadOracle();
    });

    afterEach(() => {
        oracle.WebviewUnderTest.disposeLive();
    });

    it.for(["small", "gateway", "lanes"].filter((model) => ONLY.test(`pairs-${model}`)))(
        "derives the route of every pair at the two ends of one flow of the %s model",
        { timeout: 600_000 },
        async (model) => {
            const { webview, page } = await bootPage(oracle.models[model]);
            try {
                const base = (await page.saver.saveXML({ format: true })).xml ?? "";
                await page.saver.importXML(base);
                const flows = (page.registry.getAll() as unknown as OracleElement[]).filter(
                    (element) =>
                        element.waypoints !== undefined &&
                        (element.businessObject?.$instanceOf?.("bpmn:SequenceFlow") ?? false),
                );
                const cases: OracleCase[] = [];
                // The pairs harness: L moves down 80 or bends 30 down, P moves up 80 or bends 30 up.
                const move = (id: string, sign: number): OracleEdit => ({
                    kind: "move",
                    elementId: id,
                    delta: { x: 0, y: 80 * sign },
                });
                const bend = (id: string, sign: number): OracleEdit => ({
                    kind: "waypoint",
                    elementId: id,
                    offset: 30 * sign,
                });
                for (const flow of flows) {
                    const [s, t] = [flow.source!.id, flow.target!.id];
                    const name = (cls: string, l: string, p: string) =>
                        `${model} ${cls} ${l} x ${p}`;
                    cases.push(
                        {
                            name: name("move/move", s, t),
                            flowId: flow.id,
                            cls: "move/move",
                            local: move(s, 1),
                            peer: move(t, -1),
                        },
                        {
                            name: name("move/move", t, s),
                            flowId: flow.id,
                            cls: "move/move",
                            local: move(t, 1),
                            peer: move(s, -1),
                        },
                        {
                            name: name("move/waypoint", s, flow.id),
                            flowId: flow.id,
                            cls: "move/waypoint",
                            local: move(s, 1),
                            peer: bend(flow.id, -1),
                        },
                        {
                            name: name("move/waypoint", t, flow.id),
                            flowId: flow.id,
                            cls: "move/waypoint",
                            local: move(t, 1),
                            peer: bend(flow.id, -1),
                        },
                        {
                            name: name("waypoint/move", flow.id, s),
                            flowId: flow.id,
                            cls: "waypoint/move",
                            local: bend(flow.id, 1),
                            peer: move(s, -1),
                        },
                        {
                            name: name("waypoint/move", flow.id, t),
                            flowId: flow.id,
                            cls: "waypoint/move",
                            local: bend(flow.id, 1),
                            peer: move(t, -1),
                        },
                    );
                }
                const results = [];
                for (const oracleCase of cases) {
                    const result = { model, ...(await judge(page, base, oracleCase)) };
                    results.push(result);
                    console.log(`ROUTE_ORACLE_RESULT ${JSON.stringify(result)}`);
                }
                console.log(
                    `ROUTE_ORACLE_SUMMARY ${JSON.stringify({ model, cases: results.length, byClass: tally(results) })}`,
                );
                expect(results.length).toBe(flows.length * 6);
            } finally {
                webview.dispose();
            }
        },
    );

    it.skipIf(!ONLY.test("fuzz"))(
        "derives the route of seeded moves and bends at the two ends of one flow",
        { timeout: 3_600_000 },
        async () => {
            const random = seeded(FUZZ_SEED);
            const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
            const between = (low: number, high: number) =>
                Math.round(low + random() * (high - low));
            const sourceTypes = [
                "bpmn:Task",
                "bpmn:StartEvent",
                "bpmn:ExclusiveGateway",
                "bpmn:IntermediateThrowEvent",
                "bpmn:ParallelGateway",
            ];
            const targetTypes = [
                "bpmn:Task",
                "bpmn:EndEvent",
                "bpmn:ExclusiveGateway",
                "bpmn:IntermediateThrowEvent",
                "bpmn:InclusiveGateway",
            ];
            const layouts = ["straight", "orthogonal", "orthogonal", "backward"] as const;
            const { webview, page } = await bootPage(oracle.models.small);
            const results = [];
            try {
                const emptyModel = await emptyProcess(page);
                for (let index = 0; index < FUZZ_CASES; index++) {
                    await page.saver.importXML(emptyModel);
                    const layout = pick(layouts);
                    const sourceType = pick(sourceTypes);
                    const targetType = pick(targetTypes);
                    const start = { x: between(150, 350), y: between(200, 450) };
                    const end = {
                        x:
                            start.x +
                            (layout === "backward" ? -between(200, 350) : between(220, 450)),
                        y: start.y + (layout === "straight" ? 0 : pick([-1, 1]) * between(60, 220)),
                    };
                    const root = page.root();
                    const source = page.modeling.createShape({ type: sourceType }, start, root);
                    const target = page.modeling.createShape({ type: targetType }, end, root);
                    const flow = page.modeling.connect(source, target);
                    const base = (await page.saver.saveXML({ format: true })).xml ?? "";
                    const delta = (): Point => {
                        const axis = pick(["x", "y", "xy"] as const);
                        const step = () => pick([-1, 1]) * between(20, 140);
                        return { x: axis === "y" ? 0 : step(), y: axis === "x" ? 0 : step() };
                    };
                    const bend = (): OracleEdit => ({
                        kind: "waypoint",
                        elementId: flow.id,
                        offset: pick([-1, 1]) * between(15, 70),
                        segment: between(0, Math.max(0, (flow.waypoints?.length ?? 2) - 2)),
                    });
                    const cls = (["move/move", "move/waypoint", "waypoint/move"] as const)[
                        index % 3
                    ];
                    const [localEnd, peerEnd] =
                        random() < 0.5 ? [source.id, target.id] : [target.id, source.id];
                    const local: OracleEdit =
                        cls === "waypoint/move"
                            ? bend()
                            : { kind: "move", elementId: localEnd, delta: delta() };
                    const peer: OracleEdit =
                        cls === "move/waypoint"
                            ? bend()
                            : {
                                  kind: "move",
                                  elementId:
                                      cls === "waypoint/move"
                                          ? pick([source.id, target.id])
                                          : peerEnd,
                                  delta: delta(),
                              };
                    const name = `fuzz ${index} ${layout} ${sourceType.slice(5)}->${targetType.slice(5)}`;
                    const result = {
                        model: "fuzz",
                        layout,
                        ends: `${sourceType.slice(5)}->${targetType.slice(5)}`,
                        ...(await judge(page, base, { name, flowId: flow.id, cls, local, peer })),
                    };
                    results.push(result);
                    console.log(`ROUTE_ORACLE_RESULT ${JSON.stringify(result)}`);
                }
            } finally {
                webview.dispose();
            }
            console.log(
                `ROUTE_ORACLE_SUMMARY ${JSON.stringify({ model: "fuzz", seed: FUZZ_SEED, cases: results.length, byClass: tally(results) })}`,
            );
            expect(results.length).toBe(FUZZ_CASES);
        },
    );
});

/** The small model with every element removed: a process and its plane, as our modeler writes it. */
async function emptyProcess(page: Page): Promise<string> {
    const xml = (await page.saver.saveXML({ format: true })).xml ?? "";
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    const process = parsed.getElementsByTagNameNS("*", "process")[0];
    const plane = parsed.getElementsByTagNameNS("*", "BPMNPlane")[0];
    for (const parent of [process, plane]) {
        for (const child of [...parent.children]) child.remove();
    }
    return new XMLSerializer().serializeToString(parsed);
}
