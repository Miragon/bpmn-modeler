/**
 * One direction of the webview channel: every message arrives in a task of its
 * own, `delayMs` after it was sent and never before a message sent ahead of it,
 * as VS Code's `postMessage` delivers. A shorter delay set later waits for the
 * messages already on their way.
 */
export class OrderedDelivery {
    delayMs: number;
    private lastDeliveryAt = 0;
    private readonly queue: Array<() => void> = [];
    private readonly timers = new Set<ReturnType<typeof setTimeout>>();

    constructor(delayMs = 0) {
        this.delayMs = delayMs;
    }

    send(deliver: () => void): void {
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

    hasPending(): boolean {
        return this.queue.length > 0;
    }

    /** Drops every message on its way. */
    clear(): void {
        for (const timer of this.timers) clearTimeout(timer);
        this.timers.clear();
        this.queue.length = 0;
    }
}
