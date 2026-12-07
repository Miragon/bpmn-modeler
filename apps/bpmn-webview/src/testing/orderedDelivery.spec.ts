import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OrderedDelivery } from "./orderedDelivery";

describe("the emulated webview channel", () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("delivers in a later task, after its delay", () => {
        const delivered: string[] = [];
        const channel = new OrderedDelivery(50);

        channel.send(() => delivered.push("first"));
        vi.advanceTimersByTime(49);

        expect(delivered).toEqual([]);
        expect(channel.hasPending()).toBe(true);
        vi.advanceTimersByTime(1);
        expect(delivered).toEqual(["first"]);
        expect(channel.hasPending()).toBe(false);
    });

    it("keeps a message sent with a shorter delay behind the one ahead of it", () => {
        const delivered: string[] = [];
        const channel = new OrderedDelivery(100);

        channel.send(() => delivered.push("slow"));
        channel.delayMs = 0;
        channel.send(() => delivered.push("fast"));
        vi.advanceTimersByTime(99);

        expect(delivered).toEqual([]);
        vi.advanceTimersByTime(1);
        expect(delivered).toEqual(["slow", "fast"]);
    });

    it("drops the messages on their way when cleared", () => {
        const delivered: string[] = [];
        const channel = new OrderedDelivery();

        channel.send(() => delivered.push("dropped"));
        channel.clear();
        vi.runAllTimers();

        expect(delivered).toEqual([]);
        expect(channel.hasPending()).toBe(false);
    });
});
