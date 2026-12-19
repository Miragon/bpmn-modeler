import type { ModelGraph } from "./modelGraph";

/**
 * What a crossing run does, as a pure function of its seed and the opened
 * model: a run replays it, and the same seed replays the same run.
 */

export type OpKind =
    "rename" | "move" | "documentation" | "waypoint" | "replace" | "append" | "remove";

export const OP_KINDS: readonly OpKind[] = [
    "rename",
    "move",
    "documentation",
    "waypoint",
    "replace",
    "append",
    "remove",
];

/**
 * How a step's peer write meets its local edit: `syncCrossesPush` holds the
 * page's sync until the page imported the peer's text, `pushCrossesSync`
 * holds the peer's text from the page until the host handled the page's
 * sync, `save` saves while the two cross, and `apart` lets each settle
 * before the next.
 */
export type CrossingKind = "syncCrossesPush" | "pushCrossesSync" | "save" | "apart";

export const CROSSING_KINDS: readonly CrossingKind[] = [
    "syncCrossesPush",
    "pushCrossesSync",
    "save",
    "apart",
];

export interface PlannedOp {
    /** `L<step>` for the local person, `P<peer>_<step>` for a peer; marks what the op writes. */
    readonly tag: string;
    /** 0 for the local person, 1 and up for the peers. */
    readonly actor: number;
    readonly kind: OpKind;
    /** The element the op edits; for `append` its source. */
    readonly target: string;
    /** A signed vertical offset: down for the local person, up for a peer. */
    readonly dy: number;
}

export interface PlannedStep {
    readonly crossing: CrossingKind;
    readonly local: PlannedOp;
    readonly peer: PlannedOp;
}

export interface StepPlanInput {
    readonly seed: number;
    readonly graph: ModelGraph;
    /** The local person and the peers. */
    readonly people: number;
    readonly kinds?: readonly OpKind[];
    readonly crossings?: readonly CrossingKind[];
}

/** The task an `append` with this tag adds; a peer's flow to it is `Flow_<tag>`. */
export function appendedTaskId(tag: string): string {
    return `Task_${tag}`;
}

/**
 * One step per pair of a local op kind and a crossing kind, in a seeded
 * order, each with a seeded peer op. A `remove` deletes a task its actor
 * appended in an earlier step, so the order puts enough appends first.
 */
export function planSteps({
    seed,
    graph,
    people,
    kinds = OP_KINDS,
    crossings = CROSSING_KINDS,
}: StepPlanInput): PlannedStep[] {
    const random = mulberry32(seed);
    const pairs = shuffled(
        random,
        kinds.flatMap((kind) => crossings.map((crossing) => ({ kind, crossing }))),
    );
    appendsFirst(pairs);
    const targets = targetsOf(graph);
    const appended = new Map<number, string[]>();
    const opOf = (actor: number, kind: OpKind, tag: string): PlannedOp => {
        const own = appended.get(actor) ?? [];
        appended.set(actor, own);
        const target = kind === "remove" ? (own.shift() ?? "") : pick(random, targets[kind]);
        if (kind === "append") own.push(appendedTaskId(tag));
        const dy = (actor === 0 ? 1 : -1) * (40 + 20 * Math.floor(random() * 3));
        return { tag, actor, kind, target, dy };
    };
    return pairs.map(({ kind, crossing }, index) => {
        const step = index + 1;
        const local = opOf(0, kind, `L${step}`);
        const peerNumber = 1 + Math.floor(random() * (people - 1));
        const peerKinds = kinds.filter(
            (candidate) => candidate !== "remove" || (appended.get(peerNumber)?.length ?? 0) > 0,
        );
        const peer = opOf(peerNumber, pick(random, peerKinds), `P${peerNumber}_${step}`);
        return { crossing, local, peer };
    });
}

/** How often a timed run's person picks each kind, relative to the others. */
export type OpMix = Readonly<Partial<Record<OpKind, number>>>;

export const TIMED_MIX: Readonly<Record<OpKind, number>> = {
    rename: 3,
    move: 2,
    append: 1.5,
    documentation: 1,
    waypoint: 1,
    replace: 0.5,
    remove: 0.5,
};

/**
 * `uniform` picks any element of the op's kind; `clustered` works near a
 * home of each person's, close to the others' homes half the time, and
 * follows the others' recent edits, as a team on one area of a model does.
 */
export type TargetFocus = "uniform" | "clustered";

const CLUSTER = {
    /** The share of ops within {@link CLUSTER.radius} of the person's home. */
    home: 0.6,
    /** The share of ops next to one of the others' last {@link CLUSTER.recent} ops. */
    follow: 0.25,
    radius: 2,
    recent: 5,
    /** The share of peers whose home lies within {@link CLUSTER.sharedRadius} of the previous person's. */
    sharedHome: 0.5,
    sharedRadius: 3,
};

export interface TimedOp extends PlannedOp {
    /** Milliseconds from the run's start. */
    readonly at: number;
}

export interface RunPlanInput {
    readonly seed: number;
    readonly graph: ModelGraph;
    /** The local person and the peers. */
    readonly people: number;
    readonly durationMs: number;
    readonly localMeanMs: number;
    readonly peerMeanMs: number;
    readonly focus?: TargetFocus;
    readonly mix?: OpMix;
}

/**
 * Every person's ops of a timed run, in time order. Each person's arrival
 * times are drawn first from their own seeded sequence, as the rename-only
 * runs drew them; kind and target follow from the same sequence.
 */
export function planRun({
    seed,
    graph,
    people,
    durationMs,
    localMeanMs,
    peerMeanMs,
    focus = "uniform",
    mix = TIMED_MIX,
}: RunPlanInput): TimedOp[] {
    const randoms = Array.from({ length: people }, (_, actor) =>
        mulberry32(seed * 7919 + 1 + actor),
    );
    const arrivals = randoms
        .flatMap((random, actor) =>
            exponentialTimes(random, actor === 0 ? localMeanMs : peerMeanMs, durationMs).map(
                (at) => ({ at, actor }),
            ),
        )
        .sort((a, b) => a.at - b.at || a.actor - b.actor);
    const targets = targetsOf(graph);
    const homes = focus === "clustered" ? homesOf(mulberry32(seed * 7919), graph, people) : [];
    const appended = new Map<number, string[]>();
    const made = new Map<number, number>();
    const planned: TimedOp[] = [];
    for (const { at, actor } of arrivals) {
        const random = randoms[actor];
        const n = (made.get(actor) ?? 0) + 1;
        made.set(actor, n);
        const own = appended.get(actor) ?? [];
        appended.set(actor, own);
        const kinds = (Object.keys(mix) as OpKind[]).filter((kind) =>
            kind === "remove" ? own.length > 0 : targets[kind].length > 0,
        );
        if (kinds.length === 0) continue;
        const kind = weightedPick(random, kinds, mix);
        const tag = actor === 0 ? `L${n}` : `P${actor}_${n}`;
        const target =
            kind === "remove"
                ? (own.shift() ?? "")
                : focus === "clustered"
                  ? clusteredTarget(random, graph, targets[kind], {
                        home: homes[actor],
                        recent: planned
                            .filter((op) => op.actor !== actor)
                            .slice(-CLUSTER.recent)
                            .map((op) => op.target),
                    })
                  : pick(random, targets[kind]);
        if (kind === "append") own.push(appendedTaskId(tag));
        const dy = (actor === 0 ? 1 : -1) * (40 + 20 * Math.floor(random() * 3));
        planned.push({ tag, actor, kind, target, dy, at });
    }
    return planned;
}

/** A short hash of a plan, logged with each result so two runs can be told apart. */
export function scheduleDigest(steps: readonly unknown[]): string {
    let hash = 0x811c9dc5;
    for (const char of JSON.stringify(steps)) {
        hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
}

/** `1,3-5` reads as 1, 3, 4 and 5. */
export function parseSeeds(text: string): number[] {
    return text.split(",").flatMap((part) => {
        const range = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(part);
        if (!range) return [Number(part)];
        const [from, to] = [Number(range[1]), Number(range[2])];
        return Array.from({ length: Math.max(0, to - from + 1) }, (_, offset) => from + offset);
    });
}

export function mulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Arrival times of a Poisson process with `meanMs` between arrivals, up to `durationMs`. */
export function exponentialTimes(
    random: () => number,
    meanMs: number,
    durationMs: number,
): number[] {
    const times: number[] = [];
    let t = 0;
    for (;;) {
        t += -meanMs * Math.log(1 - random());
        if (t >= durationMs) return times;
        times.push(t);
    }
}

export function pick<T>(random: () => number, items: readonly T[]): T {
    return items[Math.floor(random() * items.length)];
}

function shuffled<T>(random: () => number, items: readonly T[]): T[] {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

// Swaps a remove ahead of every append with the next append, so each remove has a task to delete.
function appendsFirst(pairs: Array<{ readonly kind: OpKind }>): void {
    let open = 0;
    for (let i = 0; i < pairs.length; i++) {
        if (pairs[i].kind === "append") open++;
        if (pairs[i].kind !== "remove") continue;
        if (open > 0) {
            open--;
            continue;
        }
        const next = pairs.findIndex((pair, at) => at > i && pair.kind === "append");
        if (next < 0) return;
        [pairs[i], pairs[next]] = [pairs[next], pairs[i]];
        i--;
    }
}

function weightedPick(random: () => number, kinds: readonly OpKind[], mix: OpMix): OpKind {
    const total = kinds.reduce((sum, kind) => sum + (mix[kind] ?? 0), 0);
    let left = random() * total;
    for (const kind of kinds) {
        left -= mix[kind] ?? 0;
        if (left < 0) return kind;
    }
    return kinds[kinds.length - 1];
}

/** The elements `hops` neighbour steps from `from` or closer, `from` included. */
function nearby(graph: ModelGraph, from: string, hops: number): Set<string> {
    const reached = new Set([from]);
    let edge = [from];
    for (let hop = 0; hop < hops && edge.length > 0; hop++) {
        edge = edge.flatMap((id) => [...graph.neighbours(id)].filter((next) => !reached.has(next)));
        for (const id of edge) reached.add(id);
    }
    return reached;
}

function homesOf(random: () => number, graph: ModelGraph, people: number): string[] {
    const nodes = graph.nodes.map((node) => node.id);
    const homes: string[] = [];
    for (let actor = 0; actor < people; actor++) {
        const previous = homes.at(-1);
        const shared = previous !== undefined && random() < CLUSTER.sharedHome;
        const pool = shared
            ? nodes.filter((id) => nearby(graph, previous, CLUSTER.sharedRadius).has(id))
            : nodes;
        homes.push(pick(random, pool));
    }
    return homes;
}

function clusteredTarget(
    random: () => number,
    graph: ModelGraph,
    pool: readonly string[],
    near: { readonly home: string; readonly recent: readonly string[] },
): string {
    const draw = random();
    const area =
        draw < CLUSTER.home
            ? nearby(graph, near.home, CLUSTER.radius)
            : draw < CLUSTER.home + CLUSTER.follow && near.recent.length > 0
              ? nearby(graph, pick(random, near.recent), 1)
              : undefined;
    const inArea = area ? pool.filter((id) => area.has(id)) : [];
    return pick(random, inArea.length > 0 ? inArea : pool);
}

function targetsOf(graph: ModelGraph): Record<Exclude<OpKind, "remove">, string[]> {
    const nodes = graph.nodes.map((node) => node.id);
    return {
        rename: nodes,
        move: nodes,
        documentation: nodes,
        waypoint: graph.flows.map((flow) => flow.id),
        replace: graph.nodes.filter((node) => /task$/i.test(node.kind)).map((node) => node.id),
        append: graph.nodes.filter((node) => node.outgoing > 0).map((node) => node.id),
    };
}
