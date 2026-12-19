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

    it("delivers nothing while held, then every held message in order, each in a task of its own", () => {
        const delivered: string[] = [];
        const channel = new OrderedDelivery(10);
        const release = channel.hold();

        channel.send(() => delivered.push("first"));
        channel.send(() => delivered.push("second"));
        vi.advanceTimersByTime(1_000);

        expect(delivered).toEqual([]);
        expect(channel.hasPending()).toBe(true);
        release();
        vi.advanceTimersByTime(10);
        expect(delivered).toEqual(["first", "second"]);
        expect(channel.hasPending()).toBe(false);
    });

    it("keeps a message sent before the hold ahead of the held ones", () => {
        const delivered: string[] = [];
        const channel = new OrderedDelivery(50);

        channel.send(() => delivered.push("before"));
        const release = channel.hold();
        channel.send(() => delivered.push("held"));
        release();
        release();
        vi.runAllTimers();

        expect(delivered).toEqual(["before", "held"]);
    });

    it("drops the held messages when cleared", () => {
        const delivered: string[] = [];
        const channel = new OrderedDelivery();
        const release = channel.hold();

        channel.send(() => delivered.push("dropped"));
        channel.clear();
        release();
        vi.runAllTimers();

        expect(delivered).toEqual([]);
        expect(channel.hasPending()).toBe(false);
    });
});
