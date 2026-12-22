import {
    type AssociationTargets,
    associationTargetsOf,
    type DeletedShapeContext,
    dataStorePlaneOf,
    detachedPlaneOf,
    giveTargetsBack,
    labelledGroupOf,
    newSourceOf,
    type PlaneUpdater,
    TARGET_PROPERTY_COMMANDS,
} from "./upstreamInternals/undoneReferenceInternals";

// After bpmn-js's listeners, which run at the default priority, and before UndonePlaces.
const AFTER_BPMN_JS = 500;
const BEFORE_BPMN_JS = 1500;

interface ReferencesEventBus {
    on<Context extends object>(
        event: string,
        priority: number,
        listener: (event: { readonly context: Context }) => void,
    ): void;
}

interface UpdaterInjector {
    get(name: "bpmnUpdater"): PlaneUpdater;
}

/** Keeps the references bpmn-js drops or makes anew on an undo or a redo. */
export class UndoneReferences {
    static readonly $inject = ["eventBus", "injector"];

    constructor(
        private readonly eventBus: ReferencesEventBus,
        private readonly injector: UpdaterInjector,
    ) {
        this.keepDefaultFlow();
        this.keepTargetProperty();
        this.keepPlane();
        this.keepDataStorePlane();
        this.keepCategoryValue();
    }

    /** A reconnect never writes its new source's default flow, so its undo leaves it alone. */
    private keepDefaultFlow(): void {
        const defaults = new WeakMap<object, unknown>();
        type Context = Parameters<typeof newSourceOf>[0];
        const event = "commandStack.connection.reconnect";
        this.eventBus.on<Context>(`${event}.revert`, AFTER_BPMN_JS, ({ context }) => {
            defaults.set(context, newSourceOf(context)?.default);
        });
        this.eventBus.on<Context>(`${event}.reverted`, AFTER_BPMN_JS, ({ context }) => {
            const flow = defaults.get(context);
            if (flow) newSourceOf(context)!.default = flow;
        });
    }

    private keepTargetProperty(): void {
        const before = new WeakMap<object, AssociationTargets>();
        const after = new WeakMap<object, AssociationTargets>();
        type Context = Parameters<typeof associationTargetsOf>[0];
        for (const command of TARGET_PROPERTY_COMMANDS) {
            const on = (step: string, listener: (context: Context) => void) =>
                this.eventBus.on<Context>(
                    `commandStack.${command}.${step}`,
                    AFTER_BPMN_JS,
                    ({ context }) => listener(context),
                );
            const remember = (context: Context, targets: WeakMap<object, AssociationTargets>) => {
                const found = associationTargetsOf(context);
                if (found) targets.set(context, found);
            };
            on("execute", (context) => remember(context, before));
            on("executed", (context) => {
                const made = after.get(context);
                if (made) giveTargetsBack(context, made);
                else remember(context, after);
            });
            on("reverted", (context) => {
                const found = before.get(context);
                if (found) giveTargetsBack(context, found);
            });
        }
    }

    private keepPlane(): void {
        const planes = new WeakMap<object, object>();
        type Context = Parameters<typeof detachedPlaneOf>[0];
        this.eventBus.on<Context>(
            "commandStack.shape.replace.preExecuted",
            AFTER_BPMN_JS,
            ({ context }) => {
                const detached = detachedPlaneOf(context);
                if (detached) planes.set(...detached);
            },
        );
        this.eventBus.on<DeletedShapeContext>(
            "commandStack.shape.delete.executed",
            AFTER_BPMN_JS,
            ({ context }) => {
                context.newRootElement ??= context.shape && planes.get(context.shape);
            },
        );
    }

    private keepDataStorePlane(): void {
        const planes = new WeakMap<object, NonNullable<ReturnType<typeof dataStorePlaneOf>>>();
        type Context = Parameters<typeof dataStorePlaneOf>[0];
        for (const command of ["shape.delete", "shape.move"]) {
            const event = `commandStack.${command}`;
            this.eventBus.on<Context>(`${event}.execute`, AFTER_BPMN_JS, ({ context }) => {
                const found = dataStorePlaneOf(context);
                if (found) planes.set(context, found);
            });
            this.eventBus.on<Context>(`${event}.reverted`, AFTER_BPMN_JS, ({ context }) => {
                const found = planes.get(context);
                if (found) this.injector.get("bpmnUpdater").updateDiParent(found.di, found.plane);
            });
        }
    }

    private keepCategoryValue(): void {
        const values = new WeakMap<object, unknown>();
        type Context = Parameters<typeof labelledGroupOf>[0];
        const event = "commandStack.label.create";
        this.eventBus.on<Context>(`${event}.execute`, BEFORE_BPMN_JS, ({ context }) => {
            values.set(context, labelledGroupOf(context)?.categoryValueRef);
        });
        this.eventBus.on<Context>(`${event}.reverted`, AFTER_BPMN_JS, ({ context }) => {
            const value = values.get(context);
            if (value) labelledGroupOf(context)!.categoryValueRef = value;
        });
    }
}
