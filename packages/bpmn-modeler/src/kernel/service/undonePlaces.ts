import { indexAt, type ListPlace, placeIn } from "../domain/listPlace";
import {
    type DiagramElements,
    type Membership,
    membershipsAt,
} from "./upstreamInternals/listMembershipInternals";

// After every listener of the command's own event; the general one fires last.
const AFTER_ALL = 100;

interface CommandEvent {
    readonly command: string;
    readonly context: object;
}

interface PlacesEventBus {
    on(event: string, priority: number, listener: (event: CommandEvent) => void): void;
}

interface DiagramServices {
    readonly canvas: { getRootElement(): unknown };
    readonly elementRegistry: { getAll(): readonly unknown[] };
    readonly bpmnjs: { getDefinitions(): object | undefined };
}

interface PlacesInjector {
    get<Name extends keyof DiagramServices>(name: Name): DiagramServices[Name];
}

interface HeldPlace extends Membership {
    readonly place: ListPlace<unknown>;
}

const listOf = ({ owner, property }: Membership): unknown[] | undefined => {
    const list = (owner as Record<string, unknown>)[property];
    return Array.isArray(list) ? list : undefined;
};

/** Whether the command took the member out; the undo of one that did not leaves it where it is by then. */
const leftItsPlace = (held: HeldPlace): boolean => listOf(held)?.[held.place.index] !== held.member;

/** Gives every element an undo brings back into a list its place there. */
export class UndonePlaces {
    static readonly $inject = ["eventBus", "injector"];

    private readonly places = new WeakMap<object, readonly HeldPlace[]>();

    constructor(eventBus: PlacesEventBus, injector: PlacesInjector) {
        const diagram: DiagramElements = {
            root: () => injector.get("canvas").getRootElement(),
            all: () => injector.get("elementRegistry").getAll(),
            definitions: () => injector.get("bpmnjs").getDefinitions(),
        };
        // Fires on a redo as well, which may start from other lists.
        eventBus.on("commandStack.execute", AFTER_ALL, ({ command, context }) => {
            const held = membershipsAt(command, context, diagram).flatMap((membership) => {
                const place = placeIn(listOf(membership) ?? [], membership.member);
                return place ? [{ ...membership, place }] : [];
            });
            // In list order, so a member's neighbour is back before it.
            held.sort((a, b) => a.place.index - b.place.index);
            this.places.set(context, held);
        });
        eventBus.on("commandStack.executed", AFTER_ALL, ({ context }) => {
            this.places.set(context, (this.places.get(context) ?? []).filter(leftItsPlace));
        });
        eventBus.on("commandStack.reverted", AFTER_ALL, ({ context }) => {
            for (const held of this.places.get(context) ?? []) this.putBack(held);
        });
    }

    private putBack(held: HeldPlace): void {
        const list = listOf(held);
        const current = list?.indexOf(held.member) ?? -1;
        // The undo put it into another list, or into none.
        if (!list || current < 0) return;
        list.splice(current, 1);
        list.splice(indexAt(list, held.place), 0, held.member);
    }
}
