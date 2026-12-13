import { describe, expect, it } from "vitest";

import { OwnHistoryAsks } from "./ownHistoryAsks";

describe("OwnHistoryAsks", () => {
    it("holds nothing before an ask", () => {
        const asks = new OwnHistoryAsks();

        expect(asks.holds()).toBe(false);
        expect(asks.answered()).toBeUndefined();
    });

    it("holds while an ask waits for its answer", () => {
        const asks = new OwnHistoryAsks();

        const ask = asks.asked();

        expect(asks.holds()).toBe(true);
        expect(asks.answered()).toBe(ask);
        expect(asks.holds()).toBe(false);
    });

    it("gives each answer to the oldest ask, as the host answers in order", () => {
        const asks = new OwnHistoryAsks();
        const first = asks.asked();
        const second = asks.asked();

        expect(asks.answered()).toBe(first);
        expect(asks.holds()).toBe(true);
        expect(asks.answered()).toBe(second);
        expect(asks.holds()).toBe(false);
    });

    it("stops holding for an ask that timed out", () => {
        const asks = new OwnHistoryAsks();
        const ask = asks.asked();

        asks.timedOut(ask);

        expect(asks.holds()).toBe(false);
    });

    it("gives the late answer of an ask that timed out to that ask, so a newer ask still holds", () => {
        const asks = new OwnHistoryAsks();
        const first = asks.asked();
        asks.timedOut(first);
        const second = asks.asked();

        expect(asks.answered()).toBe(first);
        expect(asks.holds()).toBe(true);
        expect(asks.answered()).toBe(second);
        expect(asks.holds()).toBe(false);
    });

    it("ignores a timeout of an ask already answered", () => {
        const asks = new OwnHistoryAsks();
        const first = asks.asked();
        asks.answered();
        const second = asks.asked();

        asks.timedOut(first);

        expect(asks.holds()).toBe(true);
        expect(asks.answered()).toBe(second);
    });
});
