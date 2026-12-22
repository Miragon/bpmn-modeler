import { indexAt, type ListPlace, placeIn } from "../domain/listPlace";
import {
    asContained,
    type DiagramElements,
    giveContainerBack,
    isElsewhere,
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
    /** `undefined` when no list held the member. */
    readonly place: ListPlace<unknown> | undefined;
}

const listOf = ({ owner, property }: Membership): unknown[] | undefined => {
    const list = (owner as Record<string, unknown> | undefined)?.[property];
    return Array.isArray(list) ? list : undefined;
};

/** The members with their places as the lists are now. */
function held(memberships: readonly Membership[]): HeldPlace[] {
    const places = memberships.flatMap((membership) => {
        const place = placeIn(listOf(membership) ?? [], membership.member);
        return place || !membership.owner ? [{ ...membership, place }] : [];
    });
    // In list order, so a member's neighbour is back before it.
    return places.sort((a, b) => (a.place?.index ?? 0) - (b.place?.index ?? 0));
}

const isMoved = (member: HeldPlace): boolean =>
    member.place ? listOf(member)?.[member.place.index] !== member.member : isElsewhere(member);

function putBack(member: HeldPlace): void {
    if (isElsewhere(member)) giveContainerBack(member);
    const list = listOf(member);
    const current = list?.indexOf(member.member) ?? -1;
    if (!list || !member.place || current < 0) return;
    list.splice(current, 1);
    list.splice(indexAt(list, member.place), 0, member.member);
}

/**
 * Leaves every member an undo reaches in the container and at the place it had:
 * before the command if the command moved it, else before the undo, whose
 * revert may move what the command left alone.
 */
export class UndonePlaces {
    static readonly $inject = ["eventBus", "injector"];

    private readonly before = new WeakMap<object, readonly HeldPlace[]>();
    private readonly unmoved = new WeakMap<object, readonly HeldPlace[]>();

    constructor(eventBus: PlacesEventBus, injector: PlacesInjector) {
        const diagram: DiagramElements = {
            root: () => injector.get("canvas").getRootElement(),
            all: () => injector.get("elementRegistry").getAll(),
            definitions: () => injector.get("bpmnjs").getDefinitions(),
        };
        // Fires on a redo as well, which may start from other lists.
        eventBus.on("commandStack.execute", AFTER_ALL, ({ command, context }) => {
            this.before.set(context, held(membershipsAt(command, context, diagram)));
        });
        eventBus.on("commandStack.executed", AFTER_ALL, ({ context }) => {
            const members = this.before.get(context) ?? [];
            this.before.set(context, members.filter(isMoved));
            this.unmoved.set(
                context,
                members.filter((member) => !isMoved(member)),
            );
        });
        eventBus.on("commandStack.revert", AFTER_ALL, ({ context }) => {
            this.unmoved.set(context, held((this.unmoved.get(context) ?? []).map(asContained)));
        });
        eventBus.on("commandStack.reverted", AFTER_ALL, ({ context }) => {
            (this.before.get(context) ?? []).forEach(putBack);
            (this.unmoved.get(context) ?? []).forEach(putBack);
        });
    }
}
