import { getLabel } from "bpmn-js/lib/util/LabelUtil";
import {
    EDITING_LOCK_CHANGED,
    EDITING_LOCK_REFUSED,
    EDITING_LOCK_SERVICE,
    type EditingLockChangedEvent,
    type EditingLockReason,
    type EditingLockService,
} from "@miragon/bpmn-modeler-types/domain";
import type { DisposableStore, Disposer } from "@miragon/bpmn-modeler-types";

import { commandContextElement, typingRefusedBy } from "../domain/commandContext";
import { type DragData, heldElementOf } from "../domain/dragAcrossImport";
import {
    dragAllowedWhileLocked,
    EDITABLE,
    editorActionWhileLocked,
    type EditingLockState,
    isEditingLocked,
    lockEditing,
    paletteEntryWhileLocked,
    refuseEdit,
    unlockEditing,
} from "../domain/editingLock";
import { lostElementOf, refusedEditReport } from "../domain/lostEdit";
import { COMMAND_STACK_CALLS, type CommandStackCall } from "../domain/stoppedCommand";
import { shownNameOf } from "./elementNames";
import type { ImportCarry } from "./importCarry";
import type { SurfaceReporter } from "./reporting";

type Listener = (event: never) => unknown;

interface LockEventBus {
    on(event: string, priority: number, listener: Listener): void;
    off(event: string, listener: Listener): void;
    fire(event: string, data?: object): unknown;
}

interface LockedElement {
    readonly id: string;
    readonly businessObject?: unknown;
}

/**
 * The surface's editing lock. Only the kernel takes and releases it; features
 * read it and listen to {@link EDITING_LOCK_CHANGED}.
 */
export class KernelEditingLock implements EditingLockService {
    private state: EditingLockState = EDITABLE;

    constructor(private readonly eventBus: Pick<LockEventBus, "fire">) {}

    isLocked(): boolean {
        return isEditingLocked(this.state);
    }

    get reason(): EditingLockReason | undefined {
        return this.state.kind === "locked" ? this.state.reason : undefined;
    }

    /** `false` when the surface was locked already; no event fires then. */
    lock(reason: EditingLockReason): boolean {
        return this.follow(lockEditing(this.state, reason));
    }

    unlock(): boolean {
        return this.follow(unlockEditing(this.state));
    }

    /**
     * Whether the kernel reports the refused edit: the first of this lock, or
     * one that drops text the user typed.
     */
    refuse(dropsTypedText = false): boolean {
        const refusal = refuseEdit(this.state, dropsTypedText);
        this.state = refusal.state;
        if (refusal.refused) {
            this.eventBus.fire(EDITING_LOCK_REFUSED, {});
        }
        return refusal.report;
    }

    private follow(change: { state: EditingLockState; changed: boolean }): boolean {
        // Held before the event, so a listener that reads the lock sees the new state.
        this.state = change.state;
        if (change.changed) {
            const event: EditingLockChangedEvent = { locked: this.isLocked() };
            this.eventBus.fire(EDITING_LOCK_CHANGED, event);
        }
        return change.changed;
    }
}

export function createEditingLockModule() {
    function editingLock(eventBus: LockEventBus): KernelEditingLock {
        return new KernelEditingLock(eventBus);
    }
    editingLock.$inject = ["eventBus"];
    return { [EDITING_LOCK_SERVICE]: ["factory", editingLock] };
}

/** @internal What a host does with a surface's editing lock. */
export interface EditingLockAccessor {
    lock(reason: EditingLockReason): void;
    unlock(): void;
    isLocked(): boolean;
    /** Runs on every edit the lock refuses. */
    onRefused(listener: () => void): Disposer;
}

interface LockInjector {
    get<T>(name: string, strict: false): T | null;
}

/** @internal `undefined` on a surface that cannot edit, such as the viewer. */
export function editingLockOf(surface: {
    getService<T>(name: string): T;
}): EditingLockAccessor | undefined {
    const injector = surface.getService<LockInjector>("injector");
    const lock = injector.get<KernelEditingLock>(EDITING_LOCK_SERVICE, false);
    if (!lock) {
        return undefined;
    }
    const eventBus = surface.getService<LockEventBus>("eventBus");
    return {
        lock: (reason) => {
            lock.lock(reason);
        },
        unlock: () => {
            lock.unlock();
        },
        isLocked: () => lock.isLocked(),
        onRefused: (listener) => {
            const notify = (): void => listener();
            eventBus.on(EDITING_LOCK_REFUSED, HOST_PRIORITY, notify);
            return () => eventBus.off(EDITING_LOCK_REFUSED, notify);
        },
    };
}

// Before any other listener: diagram-js-canvas-lock blocks at 10000 too.
const VETO_PRIORITY = 10000;
// Above the panel's re-render at the default 1000, so held input ends before it unmounts.
const END_INPUT_PRIORITY = 10000;
const HOST_PRIORITY = 250;
const PALETTE_PRIORITY = 250;

interface GuardServices {
    service<S>(name: string): S;
    optionalService<S>(name: string): S | undefined;
}

interface Dragging {
    context(): {
        readonly prefix: string;
        readonly data?: DragData;
    } | null;
}

interface Closable {
    isOpen(): boolean;
    close(): void;
}

interface DirectEditing {
    isActive(): boolean;
}

interface ContextPad extends Closable {
    open(target: unknown): void;
}

interface Selection {
    get(): LockedElement[];
}

type GuardedCommandStack = Record<CommandStackCall, (...args: unknown[]) => unknown> & {
    canUndo(): boolean;
    canRedo(): boolean;
};

function labelOf(element: LockedElement): string | undefined {
    return getLabel(element as unknown as Parameters<typeof getLabel>[0]);
}

const STEP_TO_TAKE: Partial<Record<CommandStackCall, "canUndo" | "canRedo">> = {
    undo: "canUndo",
    redo: "canRedo",
};

/**
 * Makes the lock hold on one bpmn-js instance: diagram-js's veto events stop the
 * user's entry points (editor actions, drags, the label editor, popup menus) and
 * a guard on the command stack stops every other caller, add-ons, the panel and
 * host pushes included. An import the kernel runs is exempt, since what it
 * executes belongs to the import.
 */
export class EditingGuard {
    private importing = 0;

    private lock: KernelEditingLock | undefined;

    constructor(
        private readonly services: GuardServices,
        private readonly carry: Pick<ImportCarry, "endHeldInput">,
        private readonly reporter: Pick<SurfaceReporter, "reportLostEdit">,
    ) {}

    /** Installs the guard on the instance just built; a surface without the lock gets none. */
    wire(store: DisposableStore, roots: readonly HTMLElement[]): void {
        const lock = this.services.optionalService<KernelEditingLock>(EDITING_LOCK_SERVICE);
        this.lock = lock;
        if (!lock) {
            return;
        }
        store.add(() => {
            if (this.lock === lock) this.lock = undefined;
        });
        const eventBus = this.services.service<LockEventBus>("eventBus");
        const on = (event: string, priority: number, listener: Listener): void => {
            eventBus.on(event, priority, listener);
            store.add(() => eventBus.off(event, listener));
        };
        on(EDITING_LOCK_CHANGED, END_INPUT_PRIORITY, ((event: EditingLockChangedEvent) =>
            this.followLock(event.locked)) as Listener);
        on("palette.changed", PALETTE_PRIORITY, (() => this.markPalette(roots)) as Listener);
        on(EDITING_LOCK_CHANGED, PALETTE_PRIORITY, (() => this.markPalette(roots)) as Listener);
        on("editorActions.allowed", VETO_PRIORITY, ((event: { action: string }) =>
            this.veto(editorActionWhileLocked(event.action) === "refuse")) as Listener);
        // Selection opens the pad; a click that selects is no edit.
        on("contextPad.open.allowed", VETO_PRIORITY, (() =>
            this.blocks() ? false : undefined) as Listener);
        on("popupMenu.open.allowed", VETO_PRIORITY, (() => this.veto(true)) as Listener);
        on("directEditing.activate.allowed", VETO_PRIORITY, ((event: { element?: LockedElement }) =>
            this.veto(true, event.element)) as Listener);
        // At its start, not its init: a press that only selects passes.
        on("drag.start", VETO_PRIORITY, (() => {
            const context = this.services.optionalService<Dragging>("dragging")?.context();
            return this.veto(
                !dragAllowedWhileLocked(context?.prefix ?? ""),
                context?.data && (heldElementOf(context.prefix, context.data) as LockedElement),
            );
        }) as Listener);
        const commandStack = this.services.optionalService<GuardedCommandStack>("commandStack");
        if (commandStack) {
            this.guardCommands(commandStack);
        }
    }

    /** Runs an import the kernel starts; what it executes is not refused. */
    async duringImport<R>(load: () => Promise<R>): Promise<R> {
        this.importing++;
        try {
            return await load();
        } finally {
            this.importing--;
        }
    }

    private blocks(): boolean {
        return this.importing === 0 && (this.lock?.isLocked() ?? false);
    }

    /** `false` stops the event's interaction; `undefined` lets it through. */
    private veto(edits: boolean, element?: LockedElement): false | undefined {
        if (!edits || !this.blocks()) {
            return undefined;
        }
        this.refuse(element);
        return false;
    }

    /** @param typed The label the refused edit would have committed, when it carries one. */
    private refuse(element: LockedElement | undefined, typed?: { text?: string }): void {
        const lock = this.lock;
        if (!lock?.refuse(typed !== undefined) || !lock.reason) {
            return;
        }
        this.reporter.reportLostEdit(
            refusedEditReport(
                lock.reason,
                lostElementOf(element, shownNameOf(element as never)),
                typed?.text,
            ),
        );
    }

    // A label editor kept open under the lock ends in a refused commit; its text is reported.
    private refuseCommand(command: unknown, context: unknown): void {
        const element = commandContextElement(context);
        const typing = typingRefusedBy(
            command,
            context,
            element && labelOf(element),
            this.services.optionalService<DirectEditing>("directEditing")?.isActive() ?? false,
        );
        if (typing.kind === "unchangedLabel") {
            return;
        }
        this.refuse(element, typing.kind === "typedLabel" ? { text: typing.text } : undefined);
    }

    private guardCommands(commandStack: GuardedCommandStack): void {
        let depth = 0;
        for (const call of COMMAND_STACK_CALLS) {
            const run = commandStack[call].bind(commandStack);
            commandStack[call] = (...args: unknown[]): unknown => {
                if (depth === 0 && this.blocks()) {
                    const step = STEP_TO_TAKE[call];
                    if (!step || commandStack[step]()) {
                        this.refuseCommand(args[0], args[1]);
                    }
                    return undefined;
                }
                depth++;
                try {
                    return run(...args);
                } finally {
                    depth--;
                }
            };
        }
    }

    private followLock(locked: boolean): void {
        const contextPad = this.services.optionalService<ContextPad>("contextPad");
        if (!locked) {
            // As diagram-js-canvas-lock does: the pad comes back for what stays selected.
            const selected = this.services.optionalService<Selection>("selection")?.get() ?? [];
            if (contextPad && selected.length > 0) {
                contextPad.open(selected.length === 1 ? selected[0] : selected);
            }
            return;
        }
        this.carry.endHeldInput();
        for (const name of ["contextPad", "popupMenu"]) {
            const closable = this.services.optionalService<Closable>(name);
            if (closable?.isOpen()) {
                closable.close();
            }
        }
    }

    private markPalette(roots: readonly HTMLElement[]): void {
        const locked = this.lock?.isLocked() ?? false;
        for (const root of roots) {
            for (const entry of root.querySelectorAll<HTMLElement>(".djs-palette .entry")) {
                if (locked && !paletteEntryWhileLocked(entry.dataset.action ?? "")) {
                    entry.setAttribute("aria-disabled", "true");
                } else {
                    entry.removeAttribute("aria-disabled");
                }
            }
        }
    }
}
