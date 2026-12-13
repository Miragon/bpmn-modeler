import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    BpmnFileQuery,
    OwnHistoryStepUnavailableQuery,
    TakeOwnHistoryStepCommand,
} from "@miragon/bpmn-modeler-shared";

import { OwnHistorySteps } from "./ownHistorySteps";

const ANSWER_TIMEOUT_MS = 1000;

function fileWith(offer: { ownHistory?: boolean; ownHistoryStep?: boolean }): BpmnFileQuery {
    return new BpmnFileQuery("<xml/>", "c7", "modeler", 1, offer);
}

function setup() {
    const order: string[] = [];
    const held = { count: 0 };
    const answered: unknown[] = [];
    const arrived: boolean[] = [];
    const noted: string[] = [];
    let pendingSync = Promise.resolve();
    const steps = new OwnHistorySteps({
        host: {
            postMessage: (message) => {
                order.push(message.type);
            },
        },
        notice: {
            hostFileArrived: (ownHistoryStep) => arrived.push(ownHistoryStep),
            ownHistoryStepAnswered: (tells) => answered.push(tells),
        },
        hold: {
            acquire: () => {
                held.count++;
                order.push("hold");
            },
            release: () => {
                held.count = 0;
                order.push("release");
            },
        },
        flushPendingSync: async () => {
            await pendingSync;
            order.push("flushed");
        },
        noteHistoryMove: (move) => noted.push(move),
        answerTimeoutMs: ANSWER_TIMEOUT_MS,
    });
    return {
        steps,
        order,
        held,
        answered,
        arrived,
        noted,
        delaySync: (until: Promise<void>) => (pendingSync = until),
    };
}

describe("OwnHistorySteps", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("follows the offer of the newest host file", () => {
        const { steps } = setup();
        expect(steps.offered()).toBe(false);

        steps.hostFileArrived(fileWith({ ownHistory: true }));
        expect(steps.offered()).toBe(true);

        steps.hostFileArrived(fileWith({}));
        expect(steps.offered()).toBe(false);
    });

    it("tells the notice whether each host file is a step the host took", () => {
        const { steps, arrived } = setup();

        steps.hostFileArrived(fileWith({ ownHistory: true }));
        steps.hostFileArrived(fileWith({ ownHistory: true, ownHistoryStep: true }));

        expect(arrived).toEqual([false, true]);
    });

    it("notes the page's moves only while the host keeps a history, so a host without one gets the same wire", () => {
        const { steps, noted } = setup();

        steps.noteMove("execute");
        steps.hostFileArrived(fileWith({ ownHistory: true }));
        steps.noteMove("undo");

        expect(noted).toEqual(["undo"]);
    });

    it("holds the page's edits, sends the edits made before, then asks", async () => {
        const { steps, order, delaySync } = setup();
        let sendSync!: () => void;
        delaySync(new Promise<void>((resolve) => (sendSync = resolve)));

        const asking = steps.ask("undo");
        await Promise.resolve();
        expect(order).toEqual(["hold"]);
        sendSync();
        await asking;

        expect(order).toEqual(["hold", "flushed", "TakeOwnHistoryStepCommand"]);
    });

    it("posts the step it asks for", async () => {
        const posted: unknown[] = [];
        const steps = new OwnHistorySteps({
            host: { postMessage: (message) => posted.push(message) },
            notice: { hostFileArrived: () => {}, ownHistoryStepAnswered: () => {} },
            hold: { acquire: () => {}, release: () => {} },
            flushPendingSync: async () => {},
            noteHistoryMove: () => {},
        });

        await steps.ask("redo");

        expect(posted).toEqual([new TakeOwnHistoryStepCommand("redo")]);
    });

    it("lets go once the step's text was imported", async () => {
        const { steps, held } = setup();
        await steps.ask("undo");

        steps.hostFileSettled(fileWith({ ownHistory: true }));
        expect(held.count).toBe(1);
        steps.hostFileSettled(fileWith({ ownHistory: true, ownHistoryStep: true }));

        expect(held.count).toBe(0);
    });

    it("lets go and tells the notice the host's cause when the host found no step", async () => {
        const { steps, held, answered } = setup();
        await steps.ask("undo");

        steps.stepUnavailable(new OwnHistoryStepUnavailableQuery("undo", "editorClosed"));

        expect(held.count).toBe(0);
        expect(answered).toEqual(["editorClosed"]);
    });

    it("holds until every step it asked for was answered", async () => {
        const { steps, order } = setup();
        await steps.ask("undo");
        await steps.ask("undo");

        steps.hostFileSettled(fileWith({ ownHistory: true, ownHistoryStep: true }));
        expect(order.filter((entry) => entry === "release")).toEqual([]);
        steps.stepUnavailable(new OwnHistoryStepUnavailableQuery("undo"));

        expect(order.filter((entry) => entry === "release")).toEqual(["release"]);
    });

    it("lets go of a step whose answer never came", async () => {
        const { steps, held } = setup();
        await steps.ask("undo");

        vi.advanceTimersByTime(ANSWER_TIMEOUT_MS);

        expect(held.count).toBe(0);
    });

    it("ignores an answer it no longer waits for", async () => {
        const { steps, order } = setup();
        await steps.ask("undo");
        vi.advanceTimersByTime(ANSWER_TIMEOUT_MS);

        steps.hostFileSettled(fileWith({ ownHistory: true, ownHistoryStep: true }));
        await steps.ask("undo");
        steps.stepUnavailable(new OwnHistoryStepUnavailableQuery("undo"));

        expect(order.filter((entry) => entry === "release")).toEqual(["release", "release"]);
    });
    it("keeps holding for a newer step when the late answer of one that timed out arrives", async () => {
        const { steps, held } = setup();
        await steps.ask("undo");
        vi.advanceTimersByTime(ANSWER_TIMEOUT_MS);
        await steps.ask("undo");

        steps.hostFileSettled(fileWith({ ownHistory: true, ownHistoryStep: true }));
        expect(held.count).toBe(1);
        steps.stepUnavailable(new OwnHistoryStepUnavailableQuery("undo"));

        expect(held.count).toBe(0);
    });

    it("lets go of the newer step at its own timeout, not at the older one's", async () => {
        const { steps, held } = setup();
        await steps.ask("undo");
        vi.advanceTimersByTime(ANSWER_TIMEOUT_MS / 2);
        await steps.ask("undo");

        steps.stepUnavailable(new OwnHistoryStepUnavailableQuery("undo"));
        vi.advanceTimersByTime(ANSWER_TIMEOUT_MS / 2);
        expect(held.count).toBeGreaterThan(0);
        vi.advanceTimersByTime(ANSWER_TIMEOUT_MS / 2);

        expect(held.count).toBe(0);
    });

    it("tells whether a step it asked for still waits for its answer", async () => {
        const { steps } = setup();
        expect(steps.stepUnanswered()).toBe(false);

        const asking = steps.ask("undo");
        expect(steps.stepUnanswered()).toBe(true);
        await asking;
        steps.stepUnavailable(new OwnHistoryStepUnavailableQuery("undo"));

        expect(steps.stepUnanswered()).toBe(false);
    });

    it("no longer counts a step as unanswered once it timed out", async () => {
        const { steps } = setup();
        await steps.ask("undo");

        vi.advanceTimersByTime(ANSWER_TIMEOUT_MS);

        expect(steps.stepUnanswered()).toBe(false);
    });
});
