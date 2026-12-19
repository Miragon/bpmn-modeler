import { describe, expect, it } from "vitest";
import { createFlushableDebounceInput } from "@miragon/bpmn-modeler-types";

import { DEBOUNCE_INPUT } from "../domain/kernelNames";
import { PendingPanelInput } from "./pendingPanelInput";

function inputIn(slot: unknown): PendingPanelInput {
    return new PendingPanelInput({
        liveService: <S>(name: string) => (name === DEBOUNCE_INPUT ? (slot as S) : undefined),
    });
}

describe("PendingPanelInput", () => {
    it("applies, reports and drops the input waiting in a flushable slot", () => {
        const debounceInput = createFlushableDebounceInput(600, {
            describeCall: () => ({ elementId: "Task_1", fieldId: "name" }),
            describeValue: ([name]) => name as string,
        });
        const applied: string[] = [];
        const setName = debounceInput((name: string) => applied.push(name));
        const pending = inputIn(debounceInput);

        setName("Approve");
        expect(pending.hasPending()).toBe(true);
        pending.flush();
        setName("Check");

        expect(applied).toEqual(["Approve"]);
        expect(pending.cancel()).toEqual([
            {
                args: ["Check"],
                origin: { elementId: "Task_1", fieldId: "name" },
                text: "Check",
            },
        ]);
        expect(pending.hasPending()).toBe(false);
    });

    it.each([
        { slot: "the stock panel's plain debounce", value: (fn: () => void) => fn },
        {
            slot: "a slot written before cancel joined the contract",
            value: { hasPending: () => true, flush: () => {} },
        },
        { slot: "no slot, as on a destroyed surface", value: undefined },
    ])("drops nothing from $slot", ({ value }) => {
        expect(inputIn(value).cancel()).toEqual([]);
    });

    it.each([
        { slot: "the stock panel's plain debounce", value: (fn: () => void) => fn },
        { slot: "no slot, as on a destroyed surface", value: undefined },
    ])("holds nothing and flushes without a throw with $slot", ({ value }) => {
        const pending = inputIn(value);

        expect(pending.hasPending()).toBe(false);
        expect(() => pending.flush()).not.toThrow();
    });
});

describe("PendingPanelInput's put-back", () => {
    const restoreMembers = {
        focusedField: () => undefined,
        readField: () => ({ kind: "waiting" }),
        openPopup: async () => false,
        writeField: () => false,
    };
    const flushable = { hasPending: () => false, flush: () => {}, cancel: () => [] };

    it("offers the slot's put-back when the slot has every member of it", () => {
        const slot = { ...flushable, ...restoreMembers };

        expect(inputIn(slot).restore()).toBe(slot);
    });

    it.each([
        {
            slot: "a slot without writeField",
            value: { ...flushable, ...restoreMembers, writeField: undefined },
        },
        { slot: "a slot written before put-back joined the contract", value: flushable },
        { slot: "no slot, as on a destroyed surface", value: undefined },
    ])("offers none with $slot", ({ value }) => {
        expect(inputIn(value).restore()).toBeUndefined();
    });

    it("counts held-back input as pending until it is released, and finishes it on a flush", () => {
        const pending = inputIn(flushable);
        const finished: string[] = [];
        const waiting = { finishNow: () => finished.push("finished") };

        pending.holdBack(waiting);
        expect(pending.hasPending()).toBe(true);
        expect(pending.hasWaitingInput()).toBe(false);
        pending.flush();
        pending.release({ finishNow: () => {} });
        expect(pending.hasPending()).toBe(true);
        pending.release(waiting);

        expect(finished).toEqual(["finished"]);
        expect(pending.hasPending()).toBe(false);
    });
});
