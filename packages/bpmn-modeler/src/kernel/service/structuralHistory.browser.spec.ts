import { afterEach, describe, expect, it } from "vitest";

import { KEEP_UNDO_XML } from "../../__fixtures__/keepUndoXml";
import { NESTED_POOL_XML } from "../../__fixtures__/peerPatchXml";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import { canvasSnapshot, withoutOrder } from "../../testing/canvasSnapshot";
import {
    type AnyService,
    closePairs,
    openModeler,
    overlaysOf,
    unclaimedIds,
} from "../../__fixtures__/peerPair";
import { objectsOf, stepsOnReplaced, strayLinks } from "../../__fixtures__/objectIdentity";
import { play, type RandomEdit, randomEdit, randomOf } from "../../__fixtures__/randomEdits";
import { DIAGRAM_RELOADS } from "../domain/diagramReloadsName";
import type { DiagramReloads } from "./diagramReloads";

/*
 * Two people edit one diagram at random: we edit, undo and redo, the peer adds,
 * removes, replaces and changes elements in our text. After every patch the
 * canvas and the export are those of a fresh import of the peer's text, and the
 * peer's change stands after we undo everything and after we redo everything.
 * No link and no kept step leads to an object another one took the place of.
 * After an undo or redo of our own id change the element's facts, and the
 * peer's references to it, stand under its other id (docs/adr/bpmn-editor-undo.md).
 *
 * VITE_HISTORY_SEEDS=1000-1999 runs other seeds.
 */

const TIMEOUT = 3_000_000;
const STEPS = 14;
const [FIRST, LAST] = String(import.meta.env.VITE_HISTORY_SEEDS ?? "1-40")
    .split("-")
    .map(Number) as [number, number];

const SEEDS = Array.from({ length: LAST - FIRST + 1 }, (_, index) => FIRST + index);

/** For the control and the planted faults, which need no more. */
const FAULT_SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

interface CommandStack {
    undo(): void;
    redo(): void;
    canUndo(): boolean;
    canRedo(): boolean;
    _stack: { id: unknown; context: AnyService }[];
    _stackIdx: number;
}

const stackOf = (modeler: BpmnModelerHandle) => modeler.getService<CommandStack>("commandStack");

/** Our editor, the peer's, and one that imports a text afresh for the comparison. */
interface Editors {
    readonly local: BpmnModelerHandle;
    readonly peer: BpmnModelerHandle;
    readonly fresh: BpmnModelerHandle;
}

/** A fault for a patched reload, called before it; @returns What to do once it patched. */
type Fault = (local: BpmnModelerHandle, incoming: string) => () => void;

interface Session {
    /** The control: no peer, so whatever the checks find is the checks' own. */
    readonly alone?: boolean;
    readonly fault?: Fault;
}

afterEach(closePairs);

/** The number of the next created id, so one edit names what it creates alike on two canvases. */
const lastId = { Ours: 0, Peer: 0 };

/** Ids that differ per side and never repeat, so a failure names who created what. */
function numberIds(modeler: BpmnModelerHandle, side: keyof typeof lastId): void {
    const { ids } = modeler.getService<AnyService>("moddle");
    ids.nextPrefixed = (prefix: string, element: unknown) => {
        const id = `${prefix}${side}_${++lastId[side]}`;
        ids.claim(id, element);
        return id;
    };
}

async function openEditors(): Promise<Editors> {
    const editors = {
        local: await openModeler(NESTED_POOL_XML),
        peer: await openModeler(NESTED_POOL_XML, 600, 400, true),
        fresh: await openModeler(NESTED_POOL_XML, 600, 400, true),
    };
    for (const modeler of Object.values(editors)) {
        // The panel's variables extraction rejects when an undo takes an id back while it reads.
        const panel = modeler.getService<AnyService>("propertiesPanel");
        panel._destroy();
        panel._render = () => undefined;
    }
    numberIds(editors.local, "Ours");
    numberIds(editors.peer, "Peer");
    numberIds(editors.fresh, "Ours");
    return editors;
}

/* ------------------------------- the checks ------------------------------ */

/**
 * What the text says, one entry per property of each element, one per member
 * of a list of references and one for the container: the order of siblings is
 * no fact, and two people's flows at one task are two facts.
 */
async function factsOf({ fresh }: Editors, xml: string): Promise<Map<string, string>> {
    const { rootElement } = await fresh.getService<AnyService>("moddle").fromXML(xml);
    const facts = new Map<string, string>();
    const put = (key: string, value: unknown) => facts.set(key, JSON.stringify(value));
    // The DI ids are random, the element each draws names it.
    const nameOf = (part: AnyService): string | undefined =>
        /^bpmndi:BPMN(Shape|Edge|Plane)$/.test(part.$type)
            ? `DI of ${part.bpmnElement?.id}`
            : /^(bpmndi|di|dc):/.test(part.$type)
              ? undefined
              : part.id;
    const properties = (part: AnyService): [AnyService, unknown][] =>
        (part.$descriptor.properties ?? [])
            .filter(({ name, isVirtual }: AnyService) => !isVirtual && Object.hasOwn(part, name))
            .map((property: AnyService) => [property, part[property.name]]);
    /** A part no id names, as a value of its holder; numbers whole, as a drawn label may sit on a half pixel. */
    const inline = (value: AnyService): unknown => {
        if (Array.isArray(value)) return value.map(inline);
        if (typeof value === "number") return Math.round(value);
        if (typeof value !== "object" || value === null) return value;
        return {
            type: value.$type,
            attributes: attributesOf(value),
            ...Object.fromEntries(
                properties(value).map(([{ name, isReference }, held]) => [
                    name,
                    isReference ? ((held as AnyService)?.id ?? null) : inline(held),
                ]),
            ),
        };
    };
    const visit = (part: AnyService, container: string): void => {
        const key = nameOf(part) ?? container;
        put(`${key} type`, part.$type);
        put(`${key} in`, container);
        for (const [name, value] of attributesOf(part)) put(`${key} ${name}`, value);
        for (const [{ name, isReference }, value] of properties(part)) {
            if (name === "id" || name === "bpmnElement") continue;
            if (isReference) {
                for (const { id } of [value].flat() as AnyService[]) put(`${key} ${name} ${id}`, 1);
                continue;
            }
            const parts = [value].flat() as AnyService[];
            const named = parts.filter((one) => one?.$type && nameOf(one));
            for (const one of named) visit(one, key);
            const unnamed = parts.filter((one) => !named.includes(one));
            if (unnamed.length > 0) put(`${key} ${name}`, inline(unnamed));
        }
    };
    for (const element of rootElement.rootElements) visit(element, "definitions");
    for (const { plane } of rootElement.diagrams) visit(plane, "definitions");
    return facts;
}

const attributesOf = (part: AnyService): [string, unknown][] =>
    Object.entries(part.$attrs ?? {})
        .filter(([name]) => !name.startsWith("xmlns"))
        .sort(([a], [b]) => (a < b ? -1 : 1));

type Facts = Awaited<ReturnType<typeof factsOf>>;

/** The facts of `now` that `before` had otherwise, `undefined` for one that is gone. */
const changedFacts = (before: Facts, now: Facts): Map<string, string | undefined> =>
    new Map(
        [...new Set([...before.keys(), ...now.keys()])]
            .filter((key) => before.get(key) !== now.get(key))
            .map((key) => [key, now.get(key)]),
    );

/** A fact by the ids our own steps on the stack have given their elements by now: undone the old ones, redone the new. */
function byIdsNow(stack: CommandStack, fact: string): string {
    const { _stack: actions, _stackIdx: index } = stack;
    const changes = actions.map(({ context }, at) => {
        const [before, after] = [context.oldProperties?.id, context.properties?.id];
        return at > index ? [after, before] : [before, after];
    });
    const renamed = (text: string, [from, to]: AnyService[]) =>
        from && to ? text.replaceAll(from, to) : text;
    const redone = changes.slice(0, index + 1).reduce(renamed, fact);
    return changes.slice(index + 1).reduceRight(renamed, redone);
}

/** The contained elements whose `$parent` is another one, which the next command would read. */
function strays(modeler: BpmnModelerHandle): string[] {
    const { rootElements, diagrams } = modeler.getService<AnyService>("bpmnjs").getDefinitions();
    const visit = (holder: AnyService): string[] =>
        (holder.$descriptor?.properties ?? [])
            .filter((property: AnyService) => !property.isReference && !property.isVirtual)
            .flatMap(({ name }: AnyService) => [holder[name]].flat())
            .filter((child: AnyService) => child?.$type)
            .flatMap((child: AnyService) => [
                // bpmn-js's own commands leave bounds and points without one, which nothing reads.
                ...(child.id !== undefined && child.$parent !== holder
                    ? [`$parent of ${child.id}: ${child.$parent?.id} | ${holder.id}`]
                    : []),
                ...visit(child),
            ]);
    return [...rootElements, ...diagrams.map(({ plane }: AnyService) => plane)].flatMap(visit);
}

const isEmpty = (value: unknown): boolean => !value || (Array.isArray(value) && value.length === 0);

/** Each field our canvas shows otherwise than a fresh import of `text`, as `where: ours | the import's`. */
async function canvasFaults(
    { local, fresh }: Editors,
    text: string,
    ordered: boolean,
): Promise<string[]> {
    await fresh.loadDiagram(text);
    const [ours, theirs] = [local, fresh].map((modeler) => {
        const snapshot = canvasSnapshot(modeler);
        return ordered ? snapshot : withoutOrder(snapshot);
    }) as [ReturnType<typeof canvasSnapshot>, ReturnType<typeof canvasSnapshot>];
    const ids = new Set([...Object.keys(ours), ...Object.keys(theirs)]);
    ids.delete("$activeRoot");
    const fields = [...ids].flatMap((id) =>
        Object.keys({ ...ours[id], ...theirs[id] })
            // A container's text runs through its children, which each have their own.
            .filter((field) => field !== "text" || !(theirs[id]?.children as unknown[])?.length)
            // Unset or empty, by whether a command or an import made the shape: both draw alike.
            .filter((field) => !isEmpty(ours[id]?.[field]) || !isEmpty(theirs[id]?.[field]))
            .map((field) => [
                `${id} ${field}`,
                JSON.stringify(ours[id]?.[field]),
                JSON.stringify(theirs[id]?.[field]),
            ]),
    );
    return [
        ...fields
            .filter(([, left, right]) => left !== right)
            .map(([where, left, right]) => `${where}: ${left} | ${right}`),
        ...(String(overlaysOf(local)) === String(overlaysOf(fresh))
            ? []
            : [`overlays: ${String(overlaysOf(local))} | ${String(overlaysOf(fresh))}`]),
        ...unclaimedIds(local, text).map((id) => `claim of ${id}: none`),
        ...strays(local),
        ...strayLinks(local),
    ];
}

interface Played {
    readonly done?: string;
    readonly threw?: unknown;
}

function tryPlay(modeler: BpmnModelerHandle, edit: RandomEdit): Played {
    try {
        return { done: play(modeler, edit) };
    } catch (threw) {
        return { threw };
    }
}

/** Plays our edit; `faults` when a fresh import of our text answers it otherwise, asked when it `counts`. */
async function playOurs(
    editors: Editors,
    edit: RandomEdit,
    counts: boolean,
): Promise<Played & { faults: string[] }> {
    const { local, fresh } = editors;
    const text = await local.exportDiagram();
    const firstId = lastId.Ours;
    const played = tryPlay(local, edit);
    if (!counts && !played.threw) return { ...played, faults: [] };

    const nextId = lastId.Ours;
    await fresh.loadDiagram(text);
    lastId.Ours = firstId;
    const theirs = tryPlay(fresh, edit);
    lastId.Ours = nextId;
    if (played.threw || theirs.threw) {
        // bpmn-js refuses some edits on any canvas; only ours alone is a fault.
        const faults = theirs.threw ? [] : [`${edit.name} throws ${String(played.threw)}`];
        return { ...played, threw: played.threw ?? theirs.threw, faults };
    }
    const [ours, imports] = [
        await factsOf(editors, await local.exportDiagram()),
        await factsOf(editors, await fresh.exportDiagram()),
    ];
    const faults = [...changedFacts(imports, ours).keys()].map(
        (key) => `${key}: ${ours.get(key)} | ${imports.get(key)}`,
    );
    return { ...played, faults };
}

const placeOf = (fault: string): string => fault.split(":")[0]!;

/* --------------------------------- a run --------------------------------- */

interface Tally {
    reloads: number;
    patched: number;
    /** Reloads that met undo or redo steps, and those that kept some. */
    withSteps: number;
    keptSteps: number;
    undosChecked: number;
    /** Sessions that ended early because bpmn-js itself threw, with no change of the peer's on the canvas. */
    abandoned: number;
}

/** Every step back and forth again; @returns The faults `check` finds on the way, which our own commands draw. */
async function ownFaults(
    local: BpmnModelerHandle,
    check: () => Promise<string[]>,
): Promise<Set<string>> {
    const stack = stackOf(local);
    const found = new Set<string>();
    const walk = async (step: "undo" | "redo", most = Infinity): Promise<number> => {
        let taken = 0;
        while (taken < most && (step === "undo" ? stack.canUndo() : stack.canRedo())) {
            stack[step]();
            taken++;
            for (const fault of await check()) found.add(placeOf(fault));
        }
        return taken;
    };
    await walk("redo", await walk("undo"));
    await walk("undo", await walk("redo"));
    return found;
}

/** @returns What the checks found first in the random session `seed`, with the steps that led there. */
async function runSession(
    editors: Editors,
    seed: number,
    tally: Tally,
    { alone, fault }: Session = {},
): Promise<string[]> {
    const { local, peer } = editors;
    const next = randomOf(seed);
    const log: string[] = [];
    const stack = stackOf(local);
    const steps = () => new Set(stack._stack.map(({ id }) => id)).size;
    const failed = (what: string, faults: readonly string[]) =>
        faults.length > 0
            ? [`seed ${seed}, ${what}: ${faults.slice(0, 4).join("; ")}\n  after ${log.join(", ")}`]
            : [];

    await local.loadDiagram(seed % 5 === 0 ? KEEP_UNDO_XML : NESTED_POOL_XML);
    const earlier = [await local.exportDiagram()];
    // Before our first edit since an import: a command draws some details otherwise than an import.
    let untouched = true;

    for (let step = 0; step < STEPS; step++) {
        const roll = next();
        if (roll < 0.5) {
            const edit = randomEdit(next);
            const { done, threw, faults } = await playOurs(editors, edit, untouched);
            const otherwise = failed(`${done} lands otherwise than on a fresh import`, faults);
            if (threw) tally.abandoned++;
            if (threw || otherwise.length > 0) return otherwise;
            if (done) {
                log.push(`ours ${done}`);
                untouched = false;
            }
            continue;
        }
        if (roll < 0.62) {
            for (let undo = 1 + Math.floor(next() * 3); undo > 0 && stack.canUndo(); undo--) {
                stack.undo();
                log.push("undo");
            }
            continue;
        }
        if (roll < 0.67) {
            if (stack.canRedo()) stack.redo();
            log.push("redo");
            continue;
        }

        const ours = await local.exportDiagram();
        const incoming = alone ? ours : await peerText(peer, ours, next, earlier, log);
        earlier.push(ours);
        if (incoming === ours && !alone) continue;

        const [was, now] = [await factsOf(editors, ours), await factsOf(editors, incoming)];
        const drawnByUs = new Set((await canvasFaults(editors, ours, true)).map(placeOf));
        const unorderedNow = async () => canvasFaults(editors, await local.exportDiagram(), false);
        let inOurHistory: Set<string>;
        try {
            inOurHistory = await ownFaults(local, unorderedNow);
        } catch {
            tally.abandoned++;
            return [];
        }
        const before = steps();
        const objects = objectsOf(local);

        let lastReload: DiagramReloads["lastReload"];
        if (!alone) {
            const plant = fault?.(local, incoming);
            await local.reloadDiagram(incoming);
            ({ lastReload } = local.getService<DiagramReloads>(DIAGRAM_RELOADS));
            if (lastReload === "patched") plant?.();
            log.push(`[${lastReload}]`);
            tally.reloads++;
        }
        if (lastReload === "imported") untouched = true;
        if (lastReload === "patched") tally.patched++;
        if (before > 0) tally.withSteps++;
        if (steps() > 0) tally.keptSteps++;

        const drawn = (await canvasFaults(editors, incoming, true)).filter(
            (found) => lastReload === "imported" || !drawnByUs.has(placeOf(found)),
        );
        const written = await factsOf(editors, await local.exportDiagram());
        const wrong = [
            ...failed("the canvas is not the import's", drawn),
            ...failed("the export is not the peer's text", [...changedFacts(now, written).keys()]),
        ];
        if (wrong.length > 0) return wrong;
        if (steps() === 0) continue;
        const onReplaced = stepsOnReplaced(local, objects);

        tally.undosChecked++;
        const peerFacts = changedFacts(was, now);
        const atEnd = async (end: string) => {
            const facts = await factsOf(editors, await local.exportDiagram());
            const reverted = [...peerFacts].filter(
                ([key, value]) =>
                    facts.get(key) !== value &&
                    facts.get(byIdsNow(stack, key)) !== (value && byIdsNow(stack, value)),
            );
            const canvas = (await unorderedNow()).filter(
                (found) => !inOurHistory.has(placeOf(found)),
            );
            return [
                ...failed(
                    `the peer's change is gone ${end}`,
                    reverted.map(([key, value]) => `${key}: ${facts.get(key)} | ${value}`),
                ),
                ...failed(`the canvas is not the import's ${end}`, canvas),
            ];
        };
        try {
            let undone = 0;
            for (; stack.canUndo(); undone++) stack.undo();
            if (undone > 0) wrong.push(...(await atEnd("after every undo")));
            for (let redo = 0; redo < undone; redo++) stack.redo();
            const back = await factsOf(editors, await local.exportDiagram());
            wrong.push(
                ...failed("undo and redo do not come back", [...changedFacts(now, back).keys()]),
            );
            let redone = 0;
            for (; stack.canRedo(); redone++) stack.redo();
            if (redone > 0) wrong.push(...(await atEnd("after every redo")));
            for (let undo = 0; undo < redone; undo++) stack.undo();
        } catch (error) {
            wrong.push(...failed("undo or redo throws", [String(error)]));
        }
        wrong.push(...failed("a kept step holds what is replaced", onReplaced));
        if (wrong.length > 0) return wrong;
    }
    return [];
}

/** Our text with one to four of the peer's edits, or, as a peer's undo writes, a text we had before. */
async function peerText(
    peer: BpmnModelerHandle,
    ours: string,
    next: () => number,
    earlier: readonly string[],
    log: string[],
): Promise<string> {
    if (next() < 0.2) {
        const at = Math.floor(next() * earlier.length);
        log.push(`peer back to text ${at}`);
        return earlier[at]!;
    }
    await peer.loadDiagram(ours);
    for (let edits = 1 + Math.floor(next() * 4); edits > 0; edits--) {
        const { done, threw } = tryPlay(peer, randomEdit(next));
        // Half an edit is no text a peer would send.
        if (threw) return ours;
        if (done) log.push(`peer ${done}`);
    }
    // As the next reader of it writes it.
    await peer.loadDiagram(await peer.exportDiagram());
    return peer.exportDiagram();
}

const newTally = (): Tally => ({
    reloads: 0,
    patched: 0,
    withSteps: 0,
    keptSteps: 0,
    undosChecked: 0,
    abandoned: 0,
});

/** The undo rule switched off: every step stays, whatever the peer changed. */
const keepsEveryStep: Fault = (local) => {
    const stack = stackOf(local);
    const { _stack: actions, _stackIdx: index } = stack;
    const kept = [...actions];
    return () => Object.assign(stack, { _stack: kept, _stackIdx: index });
};

/** The link check and its rebuild switched off: a flow its target does not know. */
const losesALink: Fault = (local) => () => {
    const flow = local
        .getService<AnyService>("elementRegistry")
        .find(({ target }: AnyService) => target?.incoming?.length);
    flow?.target.incoming.splice(flow.target.incoming.indexOf(flow), 1);
};

/** The claims switched off: an id the peer brought is free for our next element. */
const leavesIdsFree: Fault = (local, incoming) => {
    const [added] = unclaimedIds(local, incoming);
    return () => added && local.getService<AnyService>("moddle").ids.unclaim(added);
};

describe("our history across a peer's random edits", () => {
    it(
        "keeps the peer's change on every undo and redo, on the canvas and in the text",
        async () => {
            const editors = await openEditors();
            const tally = newTally();
            const found: string[] = [];
            for (const seed of SEEDS) found.push(...(await runSession(editors, seed, tally)));
            console.log(`STRUCTURAL_HISTORY ${JSON.stringify({ seeds: SEEDS.length, ...tally })}`);

            expect(found).toEqual([]);
            // Or the checks above would have judged imports, or nothing.
            expect(tally.patched / tally.reloads).toBeGreaterThan(0.75);
            expect(tally.undosChecked).toBeGreaterThan(SEEDS.length / 2);
            expect(tally.abandoned).toBeLessThan(SEEDS.length / 20);
        },
        TIMEOUT,
    );

    it(
        "finds nothing without a peer",
        async () => {
            const editors = await openEditors();
            const tally = newTally();
            const found: string[] = [];
            for (const seed of FAULT_SEEDS) {
                found.push(...(await runSession(editors, seed, tally, { alone: true })));
            }

            expect(found).toEqual([]);
            expect(tally.undosChecked).toBeGreaterThan(FAULT_SEEDS.length);
        },
        TIMEOUT,
    );

    it.each<{ name: string; fault: Fault; finding: RegExp }>([
        {
            name: "a step kept that the peer's change conflicts with",
            fault: keepsEveryStep,
            finding: /the peer's change is gone after every (undo|redo)|undo or redo throws/,
        },
        {
            name: "a step kept on an element the peer replaced",
            fault: keepsEveryStep,
            finding: /a kept step holds what is replaced/,
        },
        { name: "a flow its target does not know", fault: losesALink, finding: /incoming: / },
        { name: "an id of the peer's left free", fault: leavesIdsFree, finding: /claim of / },
    ])(
        "finds $name, planted into the patch",
        async ({ fault, finding }) => {
            const editors = await openEditors();
            const found: string[] = [];
            for (const seed of FAULT_SEEDS) {
                if (!finding.test(found.join())) {
                    found.push(...(await runSession(editors, seed, newTally(), { fault })));
                }
            }

            expect(found.join()).toMatch(finding);
        },
        TIMEOUT,
    );
});
