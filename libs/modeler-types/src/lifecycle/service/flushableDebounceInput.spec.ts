import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFlushableDebounceInput } from "./flushableDebounceInput";

const INPUT_DELAY_MS = 600;

function nameEntry() {
    const debounceInput = createFlushableDebounceInput(INPUT_DELAY_MS);
    const appliedNames: string[] = [];
    const setName = debounceInput((name: string) => {
        appliedNames.push(name);
    });
    return { debounceInput, setName, appliedNames };
}

describe("flushable debounceInput", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("runs a pending call when flushed", () => {
        const { debounceInput, setName, appliedNames } = nameEntry();

        setName("Approve invoice");
        debounceInput.flush();

        expect(appliedNames).toEqual(["Approve invoice"]);
        expect(debounceInput.hasPending()).toBe(false);
    });

    it("reports a call as pending until its debounce runs it", () => {
        const { debounceInput, setName, appliedNames } = nameEntry();

        setName("Approve invoice");
        expect(debounceInput.hasPending()).toBe(true);

        vi.advanceTimersByTime(INPUT_DELAY_MS);

        expect(appliedNames).toEqual(["Approve invoice"]);
        expect(debounceInput.hasPending()).toBe(false);
    });

    it("applies input once the given delay has passed", () => {
        const { setName, appliedNames } = nameEntry();

        setName("Approve invoice");
        vi.advanceTimersByTime(INPUT_DELAY_MS - 1);
        expect(appliedNames).toEqual([]);

        vi.advanceTimersByTime(1);
        expect(appliedNames).toEqual(["Approve invoice"]);
    });

    it("applies only the last value typed into an entry", () => {
        const { debounceInput, setName, appliedNames } = nameEntry();

        setName("Approve");
        setName("Approve invoice");
        debounceInput.flush();

        expect(appliedNames).toEqual(["Approve invoice"]);
    });

    it("runs the pending call of every entry when flushed", () => {
        const { debounceInput, setName, appliedNames } = nameEntry();
        const appliedDocumentation: string[] = [];
        const setDocumentation = debounceInput((text: string) => {
            appliedDocumentation.push(text);
        });

        setName("Approve invoice");
        setDocumentation("Checks the amount");
        debounceInput.flush();

        expect(appliedNames).toEqual(["Approve invoice"]);
        expect(appliedDocumentation).toEqual(["Checks the amount"]);
    });

    it("applies input that a flushed call debounces again", () => {
        const debounceInput = createFlushableDebounceInput(INPUT_DELAY_MS);
        const appliedPriorities: number[] = [];
        const commitPriority = debounceInput((priority: number) => {
            appliedPriorities.push(priority);
        });
        const numberFieldInput = debounceInput((priority: number) => commitPriority(priority));

        numberFieldInput(5);
        debounceInput.flush();

        expect(appliedPriorities).toEqual([5]);
        expect(debounceInput.hasPending()).toBe(false);
    });

    it("stops draining entries that keep scheduling each other", () => {
        const debounceInput = createFlushableDebounceInput(INPUT_DELAY_MS);
        let runs = 0;
        // Bounded so a flush without a pass limit fails here instead of hanging.
        const scheduleWhileBounded = (next: () => void): void => {
            runs++;
            if (runs < 1000) {
                next();
            }
        };
        const sourceField = debounceInput(() => scheduleWhileBounded(() => mirrorField()));
        const mirrorField = debounceInput(() => scheduleWhileBounded(() => sourceField()));

        sourceField();
        debounceInput.flush();

        expect(runs).toBeGreaterThan(1);
        expect(runs).toBeLessThan(1000);
        expect(debounceInput.hasPending()).toBe(true);
    });

    it("applies the other waiting input when one entry fails, then reports the failure", () => {
        const { debounceInput, setName, appliedNames } = nameEntry();
        const staleEntryFailure = new Error("the entry's view was cleared");
        const setStaleAnnotation = debounceInput(() => {
            throw staleEntryFailure;
        });

        setStaleAnnotation();
        setName("Approve invoice");

        expect(() => debounceInput.flush()).toThrow(staleEntryFailure);
        expect(appliedNames).toEqual(["Approve invoice"]);
        expect(debounceInput.hasPending()).toBe(false);
    });

    it("stops reporting a call its entry cancelled", () => {
        const { debounceInput, setName, appliedNames } = nameEntry();

        setName("Approve invoice");
        setName.cancel();
        debounceInput.flush();
        vi.advanceTimersByTime(INPUT_DELAY_MS);

        expect(debounceInput.hasPending()).toBe(false);
        expect(appliedNames).toEqual([]);
    });

    it("stops reporting a call its entry flushed itself", () => {
        const { debounceInput, setName, appliedNames } = nameEntry();

        setName("Approve invoice");
        setName.flush();

        expect(debounceInput.hasPending()).toBe(false);
        expect(appliedNames).toEqual(["Approve invoice"]);
    });

    it("drops every waiting call without running it when cancelled", () => {
        const { debounceInput, setName, appliedNames } = nameEntry();
        const appliedDocumentation: string[] = [];
        const setDocumentation = debounceInput((text: string) => {
            appliedDocumentation.push(text);
        });

        setName("Approve invoice");
        setDocumentation("Checks the amount");
        debounceInput.cancel();
        debounceInput.flush();
        vi.advanceTimersByTime(INPUT_DELAY_MS);

        expect(debounceInput.hasPending()).toBe(false);
        expect(appliedNames).toEqual([]);
        expect(appliedDocumentation).toEqual([]);
    });

    it("returns the last arguments of each call it cancelled and where the call came from", () => {
        let focused: { elementId?: string; fieldId?: string } | undefined;
        const debounceInput = createFlushableDebounceInput(INPUT_DELAY_MS, {
            describeCall: () => focused,
        });
        const setName = debounceInput((_name: string) => {});
        const setPriority = debounceInput((_priority: number, _unit: string) => {});

        focused = { elementId: "Task_1" };
        setName("Approve");
        focused = { elementId: "Task_2" };
        setPriority(5, "high");
        focused = { elementId: "Task_1", fieldId: "name" };
        setName("Approve invoice");

        expect(debounceInput.cancel()).toEqual([
            { args: ["Approve invoice"], origin: { elementId: "Task_1", fieldId: "name" } },
            { args: [5, "high"], origin: { elementId: "Task_2" } },
        ]);
        expect(debounceInput.cancel()).toEqual([]);
    });

    it("hands the owner the origin of the entry's earlier call that still waits, so a start text can stay", () => {
        const seen: unknown[] = [];
        let fieldText = "Ship order";
        const debounceInput = createFlushableDebounceInput(INPUT_DELAY_MS, {
            describeCall: (previous) => {
                seen.push(previous);
                return { fieldId: "name", startText: previous?.startText ?? fieldText };
            },
        });
        const setName = debounceInput((_name: string) => {});

        setName("D");
        fieldText = "D";
        setName("Di");
        vi.advanceTimersByTime(INPUT_DELAY_MS);
        fieldText = "Di";
        setName("Dis");

        expect(seen).toEqual([undefined, { fieldId: "name", startText: "Ship order" }, undefined]);
        expect(debounceInput.cancel()).toMatchObject([
            { origin: { fieldId: "name", startText: "Di" } },
        ]);
    });

    it("leaves the origin and the text out when no one describes the calls", () => {
        const { debounceInput, setName } = nameEntry();

        setName("Approve invoice");

        expect(debounceInput.cancel()).toEqual([
            { args: ["Approve invoice"], origin: undefined, text: undefined },
        ]);
    });

    it("returns the text the owner reads from each cancelled call's arguments when it was made", () => {
        const field = { value: "Appr" };
        const debounceInput = createFlushableDebounceInput(INPUT_DELAY_MS, {
            describeValue: ([target]) => (target as { value: string }).value,
        });
        const setName = debounceInput((_target: { value: string }) => {});

        setName(field);
        field.value = "Approve";
        setName(field);
        field.value = "Approve invoice, unsent";

        expect(debounceInput.cancel()).toEqual([
            { args: [field], origin: undefined, text: "Approve" },
        ]);
    });

    it("debounces a call made after a cancel anew", () => {
        const { debounceInput, setName, appliedNames } = nameEntry();

        setName("Approve");
        debounceInput.cancel();
        setName("Approve invoice");

        expect(debounceInput.hasPending()).toBe(true);
        vi.advanceTimersByTime(INPUT_DELAY_MS);
        expect(appliedNames).toEqual(["Approve invoice"]);
    });

    it("keeps the pending calls of separate panels apart", () => {
        const first = nameEntry();
        const second = nameEntry();

        first.setName("Approve invoice");
        second.setName("Reject invoice");
        first.debounceInput.flush();

        expect(first.appliedNames).toEqual(["Approve invoice"]);
        expect(second.appliedNames).toEqual([]);
        expect(second.debounceInput.hasPending()).toBe(true);
    });
});
