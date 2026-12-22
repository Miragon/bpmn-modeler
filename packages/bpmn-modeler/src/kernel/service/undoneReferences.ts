import { newSourceOf } from "./upstreamInternals/undoneReferenceInternals";

// After bpmn-js's listeners, which run at the default priority, and before UndonePlaces.
const AFTER_BPMN_JS = 500;

interface ReferencesEventBus {
    on<Context extends object>(
        event: string,
        priority: number,
        listener: (event: { readonly context: Context }) => void,
    ): void;
}

/** Keeps the references bpmn-js drops or makes anew on an undo or a redo. */
export class UndoneReferences {
    static readonly $inject = ["eventBus"];

    constructor(private readonly eventBus: ReferencesEventBus) {
        this.keepDefaultFlow();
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
}
