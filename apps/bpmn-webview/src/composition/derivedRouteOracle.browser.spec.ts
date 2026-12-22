import { BpmnJsFlowRouteLayout } from "@miragon/bpmn-modeler-core/flowRouteLayout";
import type { CrossingEditSides, RouteRelay } from "@miragon/bpmn-modeler-shared";
import { mergeCrossingEditDerivingRoutes } from "@miragon/bpmn-modeler-shared/crossingEdit";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import { afterEach, describe, expect, it } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { GATEWAY_PAIRS_XML, LANES_PAIRS_XML } from "../__fixtures__/pairModels";
import { bothEditsPlayed } from "../testing/bothEditsPlayed";
import { mulberry32 } from "../testing/crossingSchedule";
import {
    bendsDrawn,
    bendsLeftOut,
    bendsMissing,
    type Route,
    type RoutePoint as Point,
    routesOf,
    sameRoute,
} from "../testing/flowRoutes";
import { edgesTouchTheirShapes } from "../testing/mergedModel";
import { admitMergedBpmn } from "../testing/mergedTextGate";
import { playedRoute } from "../testing/playedRoutes";
import type { SurfaceInjector } from "../testing/surfaceServices";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * The route the host derives for a flow whose two ends, or one end and the
 * route, two sides changed, against one bpmn-js that plays both edits: move ×
 * move plays the peer's first, move × bend and bend × move the bend first.
 * A side may also move an end and bend the flow, or move an end twice. The
 * merged route must equal the played one ±1 px, or the gate refuses it with a
 * notice; it never differs, never leaves its ends and never drops a bend a
 * side drew silently, no repeated move is refused for a bend, and the
 * one-edit cases stay as often identical as today. The emulated gate runs
 * here; the case table holds the core's gate to the same verdicts. Logs one
 * `ROUTE_ORACLE_SUMMARY {json}` line per model and one `ROUTE_ORACLE_RESULT
 * {json}` line per case that is not identical. VITE_ROUTE_ORACLE_FUZZ and
 * VITE_ROUTE_ORACLE_SEED widen the fuzz.
 */

const FUZZ_CASES = Number(import.meta.env.VITE_ROUTE_ORACLE_FUZZ ?? 60);
const FUZZ_SEED = Number(import.meta.env.VITE_ROUTE_ORACLE_SEED ?? 3037);
const READY_TIMEOUT_MS = 60_000;

interface PageElement {
    readonly id: string;
    readonly waypoints?: Point[];
    readonly source?: PageElement;
    readonly target?: PageElement;
    readonly businessObject?: { $instanceOf?(type: string): boolean };
}

interface PageModeling {
    moveElements(elements: PageElement[], delta: Point): void;
    updateWaypoints(connection: PageElement, waypoints: Point[]): void;
    createShape(shape: { type: string }, position: Point, parent: PageElement): PageElement;
    connect(source: PageElement, target: PageElement): PageElement;
}

interface Saver {
    saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
    importXML(xml: string): Promise<unknown>;
}

interface Page {
    readonly surface: SurfaceInjector;
    readonly registry: ElementRegistry;
    readonly modeling: PageModeling;
    readonly saver: Saver;
}

type Edit =
    | { readonly kind: "move"; readonly elementId: string; readonly delta: Point }
    /** A bend `offset` off the middle of the ends, or off the middle of `segment`. */
    | {
          readonly kind: "bend";
          readonly elementId: string;
          readonly offset: number;
          readonly segment?: number;
      };

type CaseClass =
    | "move/move"
    | "move/bend"
    | "bend/move"
    | "move+bend/bend"
    | "bend/move+bend"
    | "move/move+bend"
    | "move+bend/move"
    | "move/move+move";

interface OracleCase {
    readonly name: string;
    readonly flowId: string;
    readonly cls: CaseClass;
    readonly local: readonly Edit[];
    readonly peer: readonly Edit[];
}

type Outcome = "identical" | "refused" | "differs";

interface CaseResult {
    readonly name: string;
    readonly cls: CaseClass;
    readonly outcome: Outcome;
    readonly verdict: string;
    readonly relaid: boolean;
    /**
     * Why the merge named the flow underived: bpmn-js laid no route, a side's
     * route was not its move alone (it bent the flow too), or the laid route
     * dropped a bend.
     */
    readonly notDerived?: "notLaid" | "sideBentToo" | "bendDropped";
    readonly undocked: boolean;
    /** The bends a side drew that the merge does not hold, as `<x>,<y>`. */
    readonly bendsLost: readonly string[];
    readonly played: string;
    readonly merged: string;
    /** The route of the play made from the three texts alone, where the merge derived one. */
    readonly playedFromTexts?: string;
    /** The bends that play finds the merge without, as `<x>,<y>`. */
    readonly bendsDroppedFromTexts?: readonly string[];
}

const routeText = (points: readonly Point[] | undefined) =>
    points ? points.map(({ x, y }) => `${x},${y}`).join(" ") : "-";

function makeEdit(page: Page, edit: Edit): void {
    const element = page.registry.get(edit.elementId) as unknown as PageElement;
    if (edit.kind === "move") {
        page.modeling.moveElements([element], edit.delta);
        return;
    }
    // The waypoint objects themselves, as BendpointMove keeps them, with the dockings behind the ends.
    const points = [...(element.waypoints ?? [])];
    if (edit.segment === undefined) {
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
    points.splice(segment + 1, 0, {
        x: Math.round((a.x + b.x) / 2) + (horizontal ? 0 : edit.offset),
        y: Math.round((a.y + b.y) / 2) + (horizontal ? edit.offset : 0),
    });
    page.modeling.updateWaypoints(element, points);
}

async function played(page: Page, base: string, edits: readonly Edit[]): Promise<string> {
    const result = await bothEditsPlayed(
        page.saver,
        base,
        edits.map((edit) => () => makeEdit(page, edit)),
    );
    if ("error" in result) throw new Error(result.error);
    return result.xml;
}

const onlyBends = (edits: readonly Edit[]) => edits.every(({ kind }) => kind === "bend");

/** The bend points each side drew: in its route, neither in the base's nor in the one its moves alone lay. */
async function addedBends(
    page: Page,
    { base, ours, theirs }: CrossingEditSides,
    { flowId, local, peer }: OracleCase,
): Promise<Point[]> {
    const bends: Point[] = [];
    for (const [text, edits] of [
        [ours, local],
        [theirs, peer],
    ] as const) {
        const moves = edits.filter(({ kind }) => kind === "move");
        const laid = moves.length === 0 ? base : await played(page, base, moves);
        const laidRoutes = [base, laid].map((xml) => routesOf(xml).get(flowId));
        bends.push(...bendsDrawn(routesOf(text).get(flowId), laidRoutes));
    }
    return bends;
}

async function judge(page: Page, base: string, oracleCase: OracleCase): Promise<CaseResult> {
    const { local, peer, flowId, cls } = oracleCase;
    const theirs = await played(page, base, peer);
    const ours = await played(page, base, local);
    const bendFirst = onlyBends(local) && !onlyBends(peer);
    const playedText = await played(
        page,
        base,
        bendFirst ? [...local, ...peer] : [...peer, ...local],
    );
    const sides: CrossingEditSides = { base, ours, theirs };

    let laid: { readonly relay: RouteRelay; readonly route: Route | undefined } | undefined;
    let sideBentToo = false;
    const layout = new BpmnJsFlowRouteLayout();
    const merge = mergeCrossingEditDerivingRoutes(sides, {
        relaidRoute: (relay) => {
            const route = layout.relaidRoute(relay);
            if (relay.flowId !== flowId) return route;
            if (!sameRoute(relay.keptRoute, relay.baseRoute)) {
                laid = { relay, route };
            } else if (laid && relaidEndOf(relay) === relaidEndOf(laid.relay)) {
                const drawn = [ours, theirs].map((text) => routesOf(text).get(flowId));
                sideBentToo = !drawn.some((side) => sameRoute(route, side));
            }
            return route;
        },
    });
    const mergedText = merge.kind === "alreadyMerged" ? theirs : undefined;
    const verdict = merge.kind === "merged" ? admitMergedBpmn(merge, sides) : merge.kind;
    const written = merge.kind === "merged" && verdict === "admitted" ? merge.text : mergedText;

    const editsRoute = routesOf(playedText).get(flowId);
    const mergedRoute = written ? routesOf(written).get(flowId) : undefined;
    const outcome: Outcome = !written
        ? "refused"
        : sameRoute(mergedRoute, editsRoute)
          ? "identical"
          : "differs";
    const fromTexts =
        merge.kind === "merged" && merge.routesDerived.includes(flowId)
            ? await playedRoute(page.surface, sides, flowId)
            : undefined;
    return {
        name: oracleCase.name,
        cls,
        outcome,
        verdict,
        relaid: laid !== undefined,
        ...(merge.kind === "merged" && merge.routesNotDerived.includes(flowId)
            ? { notDerived: notDerivedReason(laid?.route, sideBentToo) }
            : {}),
        undocked: written !== undefined && !edgesTouchTheirShapes(written),
        bendsLost: mergedRoute
            ? bendsMissing(mergedRoute, await addedBends(page, sides, oracleCase)).map(
                  ({ x, y }) => `${x},${y}`,
              )
            : [],
        played: routeText(editsRoute),
        merged: routeText(mergedRoute),
        ...(fromTexts && {
            playedFromTexts: "error" in fromTexts ? fromTexts.error : routeText(fromTexts.route),
            bendsDroppedFromTexts:
                "error" in fromTexts
                    ? []
                    : bendsLeftOut(mergedRoute, fromTexts).map(({ x, y }) => `${x},${y}`),
        }),
    };
}

/** The end a relay re-lays, which tells the relaying side's move alone from the kept side's. */
const relaidEndOf = ({ source }: RouteRelay) =>
    source.movedBy === "relaying" ? "source" : "target";

function notDerivedReason(laid: Route | undefined, sideBentToo: boolean): CaseResult["notDerived"] {
    if (!laid) return "notLaid";
    return sideBentToo ? "sideBentToo" : "bendDropped";
}

async function bootPage(xml: string): Promise<{ webview: WebviewUnderTest; page: Page }> {
    const webview = await WebviewUnderTest.boot(bootstrap, {
        xml,
        readyTimeoutMs: READY_TIMEOUT_MS,
    });
    const { surface } = webview;
    return {
        webview,
        page: {
            surface,
            registry: surface.get<ElementRegistry>("elementRegistry"),
            modeling: surface.get<PageModeling>("modeling"),
            saver: surface.get<Saver>("bpmnjs"),
        },
    };
}

function report(model: string, results: readonly CaseResult[]): void {
    const byClass: Record<string, Record<string, number>> = {};
    for (const { cls, outcome, verdict, notDerived } of results) {
        const key = outcome === "refused" ? `refused:${notDerived ?? verdict}` : outcome;
        byClass[cls] ??= {};
        byClass[cls][key] = (byClass[cls][key] ?? 0) + 1;
    }
    console.log(
        `ROUTE_ORACLE_SUMMARY ${JSON.stringify({ model, cases: results.length, byClass })}`,
    );
    for (const result of results.filter(({ outcome }) => outcome !== "identical")) {
        console.log(`ROUTE_ORACLE_RESULT ${JSON.stringify({ model, ...result })}`);
    }
}

function expectHeldToThePlay(results: readonly CaseResult[]): void {
    expect(results.filter(({ outcome }) => outcome === "differs")).toEqual([]);
    expect(results.filter(({ undocked }) => undocked)).toEqual([]);
    expect(results.filter(({ bendsLost }) => bendsLost.length > 0)).toEqual([]);
    // The timed runs know a merge's texts, not its edits: the play they judge by is this one.
    expect(
        results.filter(({ played, playedFromTexts }) => (playedFromTexts ?? played) !== played),
    ).toEqual([]);
    expect(results.filter(({ bendsDroppedFromTexts }) => bendsDroppedFromTexts?.length)).toEqual(
        [],
    );
    // The line merge alone mixes these routes; every one admitted went through the layout.
    expect(results.filter(({ outcome, relaid }) => outcome === "identical" && !relaid)).toEqual([]);
}

const ONE_EDIT_CLASSES: ReadonlySet<CaseClass> = new Set(["move/move", "move/bend", "bend/move"]);

const identicalOneEditCases = (results: readonly CaseResult[]) =>
    results.filter(({ cls, outcome }) => ONE_EDIT_CLASSES.has(cls) && outcome === "identical")
        .length;

// Pinned, so that a layout or bpmn-js change that refuses more is judged again.
const IDENTICAL_PAIRS: Readonly<Record<string, number>> = { small: 18, gateway: 24, lanes: 17 };
const IDENTICAL_FUZZ_SHARE = 0.9;

const PAIR_MODELS: Readonly<Record<string, string>> = {
    small: C7_ORDER_PROCESS_XML,
    gateway: GATEWAY_PAIRS_XML,
    lanes: LANES_PAIRS_XML,
};

/** The pairs harness's edits: the local side moves down 80 or bends 30 down, the peer up. */
function pairCases(model: string, flow: PageElement): OracleCase[] {
    const [source, target] = [flow.source?.id ?? "", flow.target?.id ?? ""];
    const move = (elementId: string, sign: number, by = 80): Edit => ({
        kind: "move",
        elementId,
        delta: { x: 0, y: by * sign },
    });
    const bend = (sign: number, by = 30): Edit => ({
        kind: "bend",
        elementId: flow.id,
        offset: by * sign,
    });
    const names = (edits: readonly Edit[]) => edits.map(({ elementId }) => elementId).join("+");
    const ends = [
        [source, target],
        [target, source],
    ] as const;
    const oracleCase = (
        cls: CaseClass,
        local: readonly Edit[],
        peer: readonly Edit[],
    ): OracleCase => ({
        name: `${model} ${cls} ${names(local)} x ${names(peer)}`,
        flowId: flow.id,
        cls,
        local,
        peer,
    });
    return [
        oracleCase("move/move", [move(source, 1)], [move(target, -1)]),
        oracleCase("move/move", [move(target, 1)], [move(source, -1)]),
        oracleCase("move/bend", [move(source, 1)], [bend(-1)]),
        oracleCase("move/bend", [move(target, 1)], [bend(-1)]),
        oracleCase("bend/move", [bend(1)], [move(source, -1)]),
        oracleCase("bend/move", [bend(1)], [move(target, -1)]),
        oracleCase("move+bend/bend", [move(source, 1), bend(1)], [bend(-1)]),
        oracleCase("bend/move+bend", [bend(1)], [move(source, -1), bend(-1)]),
        oracleCase("move/move+bend", [move(source, 1)], [move(target, -1), bend(-1)]),
        oracleCase("move+bend/move", [move(source, 1), bend(1)], [move(target, -1)]),
        // Small enough that a bend can lie beside an end, where bpmn-js lays it away.
        ...ends.map(([page, peer]) =>
            oracleCase("move/move+bend", [move(page, 1, 30)], [move(peer, -1, 40), bend(-1, 40)]),
        ),
        ...ends.map(([page, peer]) =>
            oracleCase("move/move+move", [move(page, 1)], [move(peer, 1, 50), move(peer, -1, 120)]),
        ),
    ];
}

describe("a route both sides re-drew, against bpmn-js playing both edits", () => {
    afterEach(() => {
        WebviewUnderTest.disposeLive();
    });

    it.for(Object.keys(PAIR_MODELS))(
        "derives the route of each pair at the two ends of one flow of the %s model",
        { timeout: 300_000 },
        async (model) => {
            const { webview, page } = await bootPage(PAIR_MODELS[model]);
            try {
                const base = (await page.saver.saveXML({ format: true })).xml ?? "";
                const flows = (page.registry.getAll() as unknown as PageElement[]).filter(
                    (element) =>
                        element.waypoints !== undefined &&
                        (element.businessObject?.$instanceOf?.("bpmn:SequenceFlow") ?? false),
                );
                const results: CaseResult[] = [];
                for (const oracleCase of flows.flatMap((flow) => pairCases(model, flow))) {
                    results.push(await judge(page, base, oracleCase));
                }
                report(model, results);
                expect(results.length).toBe(flows.length * 14);
                expectHeldToThePlay(results);
                expect(
                    results.filter(
                        ({ cls, notDerived }) =>
                            cls === "move/move+move" && notDerived === "bendDropped",
                    ),
                ).toEqual([]);
                expect(identicalOneEditCases(results)).toBe(IDENTICAL_PAIRS[model]);
            } finally {
                webview.dispose();
            }
        },
    );

    it(
        "derives the route of seeded moves and bends at the two ends of one new flow",
        { timeout: 1_800_000 },
        async () => {
            const random = mulberry32(FUZZ_SEED);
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
            const classes: readonly CaseClass[] = ["move/move", "move/bend", "bend/move"];
            const { webview, page } = await bootPage(C7_ORDER_PROCESS_XML);
            const results: CaseResult[] = [];
            try {
                const empty = emptyProcess((await page.saver.saveXML({ format: true })).xml ?? "");
                for (let index = 0; index < FUZZ_CASES; index++) {
                    await page.saver.importXML(empty);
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
                    const root = page.registry.find(
                        (element) => element.parent === undefined,
                    ) as unknown as PageElement;
                    const source = page.modeling.createShape({ type: sourceType }, start, root);
                    const target = page.modeling.createShape({ type: targetType }, end, root);
                    const flow = page.modeling.connect(source, target);
                    const base = (await page.saver.saveXML({ format: true })).xml ?? "";
                    const delta = (): Point => {
                        const axis = pick(["x", "y", "xy"] as const);
                        const step = () => pick([-1, 1]) * between(20, 140);
                        return { x: axis === "y" ? 0 : step(), y: axis === "x" ? 0 : step() };
                    };
                    const bend = (): Edit => ({
                        kind: "bend",
                        elementId: flow.id,
                        offset: pick([-1, 1]) * between(15, 70),
                        segment: between(0, Math.max(0, (flow.waypoints?.length ?? 2) - 2)),
                    });
                    const cls = classes[index % classes.length];
                    const [localEnd, peerEnd] =
                        random() < 0.5 ? [source.id, target.id] : [target.id, source.id];
                    const local: Edit =
                        cls === "bend/move"
                            ? bend()
                            : { kind: "move", elementId: localEnd, delta: delta() };
                    const peer: Edit =
                        cls === "move/bend"
                            ? bend()
                            : {
                                  kind: "move",
                                  elementId:
                                      cls === "bend/move" ? pick([source.id, target.id]) : peerEnd,
                                  delta: delta(),
                              };
                    const name = `fuzz ${index} ${layout} ${sourceType.slice(5)}->${targetType.slice(5)}`;
                    results.push(
                        await judge(page, base, {
                            name,
                            flowId: flow.id,
                            cls,
                            local: [local],
                            peer: [peer],
                        }),
                    );
                }
            } finally {
                webview.dispose();
            }
            report(`fuzz seed ${FUZZ_SEED}`, results);
            expect(results.length).toBe(FUZZ_CASES);
            expectHeldToThePlay(results);
            expect(identicalOneEditCases(results) / FUZZ_CASES).toBeGreaterThanOrEqual(
                IDENTICAL_FUZZ_SHARE,
            );
        },
    );
});

/** A model's text with every element of its process and plane removed. */
function emptyProcess(xml: string): string {
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    for (const parent of [
        parsed.getElementsByTagNameNS("*", "process")[0],
        parsed.getElementsByTagNameNS("*", "BPMNPlane")[0],
    ]) {
        for (const child of [...parent.children]) child.remove();
    }
    return new XMLSerializer().serializeToString(parsed);
}
