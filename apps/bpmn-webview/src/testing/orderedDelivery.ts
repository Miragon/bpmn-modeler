/**
 * One direction of the webview channel: every message arrives in a task of its
 * own, `delayMs` after it was sent and never before a message sent ahead of it,
 * as VS Code's `postMessage` delivers. A shorter delay set later waits for the
 * messages already on their way. {@link hold} keeps messages back until a test
 * lets them go, so a crossing happens on an event rather than by timing.
 */
export class OrderedDelivery {
    delayMs: number;
    private lastDeliveryAt = 0;
    private readonly queue: Array<() => void> = [];
    private readonly timers = new Set<ReturnType<typeof setTimeout>>();
    private held: Array<() => void> | undefined;

    constructor(delayMs = 0) {
        this.delayMs = delayMs;
    }

    send(deliver: () => void): void {
        if (this.held) {
            this.held.push(deliver);
            return;
        }
        const now = performance.now();
        const deliveryAt = Math.max(now + this.delayMs, this.lastDeliveryAt);
        this.lastDeliveryAt = deliveryAt;
        this.queue.push(deliver);
        // Each timer delivers the queue's head, not its own message: timers due at
        // the same moment may fire in either order, the queue keeps them in sequence.
        const timer = setTimeout(() => {
            this.timers.delete(timer);
            this.queue.shift()?.();
        }, deliveryAt - now);
        this.timers.add(timer);
    }

    /** Keeps every message sent from now on until the returned release, which sends them in order. */
    hold(): () => void {
        const held: Array<() => void> = [];
        this.held = held;
        return () => {
            if (this.held !== held) return;
            this.held = undefined;
            for (const deliver of held) this.send(deliver);
        };
    }

    hasPending(): boolean {
        return this.queue.length > 0 || (this.held?.length ?? 0) > 0;
    }

    /** Drops every message on its way or held. */
    clear(): void {
        for (const timer of this.timers) clearTimeout(timer);
        this.timers.clear();
        this.queue.length = 0;
        this.held = undefined;
    }
}
