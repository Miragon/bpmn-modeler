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
 * page's sync until the page imported the peer's text, `editBeforeImport`
 * edits after the peer's text reached the page and before the page handled
 * it, `save` saves while the peer's text and the edit's sync cross, and
 * `apart` lets each settle before the next.
 */
export type CrossingKind = "syncCrossesPush" | "editBeforeImport" | "save" | "apart";

export const CROSSING_KINDS: readonly CrossingKind[] = [
    "syncCrossesPush",
    "editBeforeImport",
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

/** A short hash of a plan, logged with each result so two runs can be told apart. */
export function scheduleDigest(steps: readonly PlannedStep[]): string {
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
