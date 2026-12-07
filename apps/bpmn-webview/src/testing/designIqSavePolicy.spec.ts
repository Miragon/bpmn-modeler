import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { DESIGN_IQ_SAVE_DEBOUNCE_MS, DesignIqSavePolicy } from "./designIqSavePolicy";

describe("designIQ's save policy", () => {
    let document: { isDirty: boolean };
    let save: Mock<() => void>;
    let policy: DesignIqSavePolicy;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        document = { isDirty: true };
        save = vi.fn<() => void>();
        policy = new DesignIqSavePolicy(document, save);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("saves once, 300 ms after the last change of a burst", () => {
        policy.documentChanged();
        vi.advanceTimersByTime(200);
        policy.documentChanged();
        vi.advanceTimersByTime(DESIGN_IQ_SAVE_DEBOUNCE_MS - 1);

        expect(save).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(save).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(DESIGN_IQ_SAVE_DEBOUNCE_MS);
        expect(save).toHaveBeenCalledTimes(1);
    });

    it("leaves a document that is clean by then alone", () => {
        policy.documentChanged();
        document.isDirty = false;
        vi.advanceTimersByTime(DESIGN_IQ_SAVE_DEBOUNCE_MS);

        expect(save).not.toHaveBeenCalled();
    });

    it("saves nothing once disposed", () => {
        policy.documentChanged();
        policy.dispose();
        vi.advanceTimersByTime(DESIGN_IQ_SAVE_DEBOUNCE_MS);

        expect(save).not.toHaveBeenCalled();
    });
});
