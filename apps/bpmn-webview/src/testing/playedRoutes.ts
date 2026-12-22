/**
 * The one judgement of a route a merge derived: it is right where it lies as
 * one bpmn-js lays it after both sides' changes and holds every bend they drew,
 * played here from the merge's three texts alone, so a run without the two
 * edits at hand can ask for it. The play alone is not enough: bpmn-js drops a
 * redundant bend, and a bend of the side played second is never made.
 * `derivedRouteOracle.browser.spec.ts` holds this play to the one that makes
 * the edits themselves.
 */

import type { CrossingEditSides } from "@miragon/bpmn-modeler-shared";

import { bothEditsPlayed, type PlayingModeler, playOrder } from "./bothEditsPlayed";
import {
    bendsLeftOut,
    flowsOnPlay,
    type PlayedRoute,
    type Route,
    type RoutePoint,
    routesOf,
    type SideRoute,
} from "./flowRoutes";
import type { HostTextVersion } from "./hostDocument";
import { shapeBoxesOf } from "./mergedModel";
import { modelGraph } from "./modelGraph";
import type { HeldText } from "./placementOracle";
import type { SurfaceInjector } from "./surfaceServices";

interface DockedPoint extends RoutePoint {
    /** The point the end docks at, which bpmn-js crops at the shape's outline and shifts with it. */
    readonly original?: RoutePoint;
}

interface PlayedElement {
    readonly id: string;
    readonly waypoints?: readonly DockedPoint[];
}

interface PlayedModeling {
    moveElements(elements: PlayedElement[], delta: RoutePoint): void;
    updateWaypoints(connection: PlayedElement, waypoints: DockedPoint[]): void;
}

/** The shapes `to` holds elsewhere than `from`, each with how far it moved. */
export function shapeMoves(from: string, to: string): Map<string, RoutePoint> {
    const before = shapeBoxesOf(from);
    return new Map(
        [...shapeBoxesOf(to)].flatMap(([id, box]) => {
            const was = before.get(id);
            const delta = was && { x: box.x - was.x, y: box.y - was.y };
            return delta && (delta.x !== 0 || delta.y !== 0) ? [[id, delta] as const] : [];
        }),
    );
}

/** The edits that move the shapes of `moves` in the editor, one after the other. */
export function movesPlayed(
    surface: SurfaceInjector,
    moves: Iterable<readonly [string, RoutePoint]>,
): Array<() => void> {
    return [...moves].map(([id, delta]) => () => {
        surface
            .get<PlayedModeling>("modeling")
            .moveElements([playedElement(surface, id)], { ...delta });
    });
}

/**
 * The route bpmn-js lays for the flow after both sides' changes of it, in the
 * order `playOrder` gives them: from the base, the first side's move of an end
 * and its route, then the other side's move of an end; with the routes both
 * sides drew, or why the play failed.
 */
export async function playedRoute(
    surface: SurfaceInjector,
    sides: CrossingEditSides,
    flowId: string,
): Promise<PlayedRoute | { readonly error: string }> {
    const flow = modelGraph(sides.base).flows.find(({ id }) => id === flowId);
    if (!flow) return { error: `the base holds no flow ${flowId}` };
    const sideOf = (text: string) => {
        const endMoves = [...shapeMoves(sides.base, text)].filter(
            ([id]) => id === flow.source || id === flow.target,
        );
        return {
            kind: endMoves.length > 0 ? "move" : "waypoint",
            endMoves,
            route: routesOf(text).get(flowId),
        };
    };
    const playOnBase = (edits: ReadonlyArray<() => void>) =>
        bothEditsPlayed(surface.get<PlayingModeler>("bpmnjs"), sides.base, edits);
    const [first, second] = playOrder(sideOf(sides.ours), sideOf(sides.theirs));
    const baseRoute = routesOf(sides.base).get(flowId) ?? [];
    const drawn: SideRoute[] = [];
    for (const { endMoves, route: keptRoute = [] } of [first, second]) {
        if (endMoves.length === 0) {
            drawn.push({ baseRoute, keptRoute });
            continue;
        }
        const movesAlone = await playOnBase(movesPlayed(surface, endMoves));
        if ("error" in movesAlone) return movesAlone;
        const laidForItsMove = routesOf(movesAlone.xml).get(flowId) ?? [];
        drawn.push({ baseRoute, keptRoute, laidForItsMove });
    }
    const played = await playOnBase([
        ...movesPlayed(surface, first.endMoves),
        () => drawRoute(surface, flowId, first.route),
        ...movesPlayed(surface, second.endMoves),
    ]);
    return "error" in played ? played : { route: routesOf(played.xml).get(flowId), sides: drawn };
}

/** A bend a person drags keeps where the flow's ends dock, so the drawn route takes the canvas's dockings. */
function drawRoute(surface: SurfaceInjector, flowId: string, route: Route | undefined): void {
    const connection = playedElement(surface, flowId);
    const drawn = connection.waypoints ?? [];
    if (!route) throw new Error(`${flowId} has no route to draw`);
    const docked = (point: RoutePoint, end: DockedPoint | undefined): DockedPoint =>
        end?.original ? { ...point, original: end.original } : { ...point };
    surface.get<PlayedModeling>("modeling").updateWaypoints(
        connection,
        route.map((point, at) =>
            at === 0
                ? docked(point, drawn[0])
                : at === route.length - 1
                  ? docked(point, drawn.at(-1))
                  : { ...point },
        ),
    );
}

function playedElement(surface: SurfaceInjector, id: string): PlayedElement {
    const element = surface
        .get<{ get(id: string): PlayedElement | undefined }>("elementRegistry")
        .get(id);
    if (!element) throw new Error(`${id} is not on the canvas`);
    return element;
}

/** A page to play on, booted only where something is played. */
export type WithPage = <T>(play: (surface: SurfaceInjector) => Promise<T>) => Promise<T>;

export type JudgedVersion = HostTextVersion &
    HeldText & {
        /** Why a derived route could not be played, which leaves it off the play. */
        readonly routePlayErrors?: readonly string[];
        /** The bends the derived routes lack, as `<flow id> <x>,<y>`. */
        readonly bendsDropped?: readonly string[];
    };

/** A document's texts with the judgement of every route a merged write derived. */
export async function judgedHistory(
    history: readonly HostTextVersion[],
    withPage: WithPage,
): Promise<readonly JudgedVersion[]> {
    if (!history.some(({ routesDerived }) => routesDerived?.length)) return history;
    return withPage(async (surface) => {
        const judged: JudgedVersion[] = [];
        for (const version of history) {
            const { sides, routesDerived, text } = version;
            if (!sides || !routesDerived?.length) {
                judged.push(version);
                continue;
            }
            const played = new Map<string, PlayedRoute>();
            const routePlayErrors: string[] = [];
            for (const id of routesDerived) {
                const play = await playedRoute(surface, sides, id);
                if ("error" in play) routePlayErrors.push(`${id}: ${play.error}`);
                else played.set(id, play);
            }
            const written = routesOf(text);
            judged.push({
                ...version,
                routesOnPlay: flowsOnPlay(text, played),
                routePlayErrors,
                bendsDropped: [...played].flatMap(([id, play]) =>
                    bendsLeftOut(written.get(id), play).map(({ x, y }) => `${id} ${x},${y}`),
                ),
            });
        }
        return judged;
    });
}
