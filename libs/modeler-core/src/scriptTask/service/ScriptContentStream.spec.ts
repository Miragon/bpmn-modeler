import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UpdateScriptContentQuery } from "@miragon/bpmn-modeler-shared";

import { createTestHost } from "../../testing/createTestHost";
import { OpenScriptTab } from "../domain/OpenScriptTabs";
import {
    SCRIPT_STREAM_DEBOUNCE_MS,
    ScriptContentStream,
    ScriptEditDelivery,
} from "./ScriptContentStream";

const TASK_PATH = "/scripts/Task_1.groovy";
const LISTENER_PATH = "/scripts/start.groovy";

function scriptTaskOf(editorId: string): OpenScriptTab {
    return { editorId, elementId: "Task_1", kind: "script-task", listenerIndex: undefined };
}

/** Records where each edit went; `holdNotTaken` holds the core's writes until released. */
class RecordingDelivery {
    readonly taken: Array<[string, string]> = [];
    readonly notTaken: Array<[string, OpenScriptTab, string]> = [];
    readonly written: string[] = [];
    private held: Promise<void> | undefined;
    private releaseHeld: () => void = () => undefined;

    holdNotTaken(): void {
        this.held = new Promise((resolve) => (this.releaseHeld = resolve));
    }

    release(): void {
        this.releaseHeld();
    }

    readonly delivery: ScriptEditDelivery = {
        taken: (tabPath, content) => {
            this.taken.push([tabPath, content]);
        },
        notTaken: async (tabPath, tab, content) => {
            this.notTaken.push([tabPath, tab, content]);
            await this.held;
            this.written.push(content);
        },
    };
}

function createStream() {
    const host = createTestHost();
    const diagram = host.openEditor("/ws/order.bpmn");
    const recorded = new RecordingDelivery();
    const stream = new ScriptContentStream(host.store, host.notifier, recorded.delivery);
    const task = scriptTaskOf(diagram.id);
    const listener: OpenScriptTab = {
        editorId: diagram.id,
        elementId: "Task_1",
        kind: "execution-listener",
        listenerIndex: 0,
    };
    return { host, diagram, stream, recorded, task, listener };
}

const contentOf = (tab: OpenScriptTab, content: string) =>
    new UpdateScriptContentQuery(tab.elementId, tab.kind, tab.listenerIndex, content);

describe("ScriptContentStream", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("streams a burst of edits as one update with the last content once typing pauses", async () => {
        const { diagram, stream, recorded, task } = createStream();

        stream.push(TASK_PATH, task, "a");
        stream.push(TASK_PATH, task, "ab");
        await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS - 1);
        expect(diagram.posted).toEqual([]);

        await vi.advanceTimersByTimeAsync(1);
        expect(diagram.posted).toEqual([contentOf(task, "ab")]);
        expect(recorded.taken).toEqual([[TASK_PATH, "ab"]]);
        expect(recorded.notTaken).toEqual([]);
    });

    it("waits 300 ms for a pause", () => {
        expect(SCRIPT_STREAM_DEBOUNCE_MS).toBe(300);
    });

    it("streams each tab on its own", async () => {
        const { diagram, stream, task, listener } = createStream();

        stream.push(TASK_PATH, task, "task");
        stream.push(LISTENER_PATH, listener, "listener");
        await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

        expect(diagram.posted).toEqual([contentOf(task, "task"), contentOf(listener, "listener")]);
    });

    it("drops a pending edit on cancel and streams the next one", async () => {
        const { diagram, stream, task } = createStream();

        stream.push(TASK_PATH, task, "stale");
        stream.cancel(TASK_PATH);
        await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
        expect(diagram.posted).toEqual([]);

        stream.push(TASK_PATH, task, "fresh");
        await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
        expect(diagram.posted).toEqual([contentOf(task, "fresh")]);
    });

    it("streams a pending edit at once on flush", async () => {
        const { diagram, stream, task } = createStream();

        stream.push(TASK_PATH, task, "last keystroke");
        await stream.flush(TASK_PATH);

        expect(diagram.posted).toEqual([contentOf(task, "last keystroke")]);
    });

    it("flushes a tab with nothing pending without streaming", async () => {
        const { diagram, stream } = createStream();

        await stream.flush(TASK_PATH);

        expect(diagram.posted).toEqual([]);
    });

    it("cancels and stops a tab that never streamed", () => {
        const { stream } = createStream();

        expect(() => {
            stream.cancel(TASK_PATH);
            stream.stop(TASK_PATH);
        }).not.toThrow();
    });

    it("drops a pending edit on stop, and a tab opened again streams afresh", async () => {
        const { diagram, stream, task } = createStream();

        stream.push(TASK_PATH, task, "before close");
        stream.stop(TASK_PATH);
        await stream.flush(TASK_PATH);
        expect(diagram.posted).toEqual([]);
        // A cancelled sender would stream the same; only the map shows a stopped tab leaking.
        expect((stream as never as { senders: Map<string, unknown> }).senders.has(TASK_PATH)).toBe(
            false,
        );

        stream.push(TASK_PATH, task, "reopened");
        await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
        expect(diagram.posted).toEqual([contentOf(task, "reopened")]);
    });

    it("hands an edit no page took to the core, without logging", async () => {
        const { host, diagram, stream, recorded, task } = createStream();
        diagram.page = "unloaded";

        stream.push(TASK_PATH, task, "typed while torn down");
        await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

        expect(recorded.notTaken).toEqual([[TASK_PATH, task, "typed while torn down"]]);
        expect(recorded.taken).toEqual([]);
        expect(host.notifier.loggedErrors).toEqual([]);
    });

    it("hands an edit the host dropped to the core", async () => {
        const { diagram, stream, recorded, task } = createStream();
        vi.spyOn(diagram, "postMessage").mockResolvedValueOnce(false);

        stream.push(TASK_PATH, task, "dropped");
        await stream.flush(TASK_PATH);

        expect(recorded.written).toEqual(["dropped"]);
    });

    it("resolves a flush only once the core wrote the edit no page took", async () => {
        const { diagram, stream, recorded, task } = createStream();
        diagram.page = "unloaded";
        recorded.holdNotTaken();
        let flushed = false;

        stream.push(TASK_PATH, task, "last keystroke");
        const flushing = stream.flush(TASK_PATH).then(() => (flushed = true));
        await vi.advanceTimersByTimeAsync(0);
        expect(recorded.notTaken).toHaveLength(1);
        expect(flushed).toBe(false);
        recorded.release();
        await flushing;

        expect(recorded.written).toEqual(["last keystroke"]);
    });

    it("logs an edit the page cannot take, hands it to the core and keeps streaming", async () => {
        const { host, diagram, stream, recorded, task } = createStream();
        const failure = new Error("webview gone");
        vi.spyOn(diagram, "postMessage").mockRejectedValueOnce(failure);

        stream.push(TASK_PATH, task, "lost");
        await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
        stream.push(TASK_PATH, task, "kept");
        await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);

        expect(host.notifier.loggedErrors).toEqual([failure]);
        expect(recorded.written).toEqual(["lost"]);
        expect(diagram.posted).toEqual([contentOf(task, "kept")]);
    });

    it("sends a tab's next edit only once the core wrote the one before", async () => {
        const { diagram, stream, recorded, task } = createStream();
        diagram.page = "unloaded";
        recorded.holdNotTaken();

        stream.push(TASK_PATH, task, "first");
        await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
        stream.push(TASK_PATH, task, "second");
        await vi.advanceTimersByTimeAsync(SCRIPT_STREAM_DEBOUNCE_MS);
        expect(recorded.notTaken.map(([, , content]) => content)).toEqual(["first"]);
        recorded.release();
        await stream.flush(TASK_PATH);

        expect(recorded.written).toEqual(["first", "second"]);
    });
});
