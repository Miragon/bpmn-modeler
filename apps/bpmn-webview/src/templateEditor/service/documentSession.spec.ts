import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { IMPORT_THROTTLE_MIN_MS } from "@miragon/bpmn-modeler-editor-chrome";
import {
    type Command,
    DocumentFlushedCommand,
    ElementTemplateFileQuery,
    FlushDocumentQuery,
    SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";

import { TemplateDocumentSession } from "./documentSession";

let posted: Command[];
let shown: { text: string; origin: string }[];
let flushLock: { acquire: Mock<() => void>; release: Mock<() => void> };
let session: TemplateDocumentSession;

beforeEach(() => {
    vi.useFakeTimers();
    posted = [];
    shown = [];
    flushLock = { acquire: vi.fn(), release: vi.fn() };
    session = new TemplateDocumentSession(
        { postMessage: (message) => posted.push(message) },
        (text, origin) => shown.push({ text, origin }),
        flushLock,
    );
});

afterEach(() => {
    session.dispose();
    vi.useRealTimers();
});

const syncs = () => posted.filter((message) => message instanceof SyncDocumentCommand);

/** Lets every microtask run without advancing a timer, as a task does before the next one starts. */
async function endOfTask(): Promise<void> {
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
}

/** Shows the host's first file and lets the import throttle's window after it pass. */
async function showFirstFile(text: string, revision?: number): Promise<void> {
    await session.receive(new ElementTemplateFileQuery(text, undefined, revision));
    await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
}

describe("TemplateDocumentSession", () => {
    it("shows the host's file at once and a later host edit in the task it arrives in", async () => {
        await session.receive(new ElementTemplateFileQuery('{"id":"a"}', undefined, 1));
        expect(shown).toEqual([{ text: '{"id":"a"}', origin: "host" }]);
        expect(session.text).toBe('{"id":"a"}');
        await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);

        await session.receive(new ElementTemplateFileQuery('{"id":"b"}', undefined, 2));

        expect(shown.at(-1)).toEqual({ text: '{"id":"b"}', origin: "host" });
        expect(vi.getTimerCount()).toBe(0);
    });

    it("takes every file of a host that sends no revision, like IntelliJ's preview", async () => {
        await showFirstFile("one");

        await session.receive(new ElementTemplateFileQuery("two"));

        expect(session.text).toBe("two");
    });

    it("ignores a file older than the one it shows", async () => {
        await session.receive(new ElementTemplateFileQuery('{"id":"new"}', undefined, 3));

        await session.receive(new ElementTemplateFileQuery('{"id":"old"}', undefined, 2));
        await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);

        expect(session.text).toBe('{"id":"new"}');
    });

    it("throttles a stream of host edits to the newest one", async () => {
        await showFirstFile('{"id":"a"}', 1);

        void session.receive(new ElementTemplateFileQuery('{"id":"b"}', undefined, 2));
        await endOfTask();
        void session.receive(new ElementTemplateFileQuery('{"id":"c"}', undefined, 3));
        void session.receive(new ElementTemplateFileQuery('{"id":"d"}', undefined, 4));
        await endOfTask();
        expect(session.text).toBe('{"id":"b"}');
        await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);

        expect(shown.map(({ text }) => text)).toEqual([
            '{"id":"a"}',
            '{"id":"b"}',
            '{"id":"d"}',
        ]);
    });

    it("sends every edit to the host in the task it was made in", async () => {
        await session.receive(new ElementTemplateFileQuery('{"id":"a"}', undefined, 4));

        session.edit('{"id":"ab"}');
        session.edit('{"id":"abc"}');
        expect(shown.at(-1)).toEqual({ text: '{"id":"abc"}', origin: "edit" });
        await endOfTask();
        session.edit('{"id":"abcd"}');
        await endOfTask();

        expect(syncs()).toEqual([
            new SyncDocumentCommand('{"id":"abc"}', 4),
            new SyncDocumentCommand('{"id":"abcd"}', 4),
        ]);
        expect(vi.getTimerCount()).toBe(0);
    });

    it("sends an edit made while a host edit waits for its import, at the revision it shows", async () => {
        await session.receive(new ElementTemplateFileQuery('{"id":"a"}', undefined, 1));

        const update = session.receive(
            new ElementTemplateFileQuery('{"id":"theirs"}', undefined, 2),
        );
        session.edit('{"id":"mine"}');
        await endOfTask();
        expect(syncs()).toEqual([new SyncDocumentCommand('{"id":"mine"}', 1)]);
        await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);
        await update;

        expect(session.text).toBe('{"id":"theirs"}');
    });

    it("answers clean to a save once its edits went out", async () => {
        await session.receive(new ElementTemplateFileQuery('{"id":"a"}', undefined, 1));
        session.edit('{"id":"sent"}');
        await endOfTask();

        await session.respondToFlush(new FlushDocumentQuery(6, false));

        expect(posted.at(-1)).toEqual(new DocumentFlushedCommand(6, undefined, "clean", 1));
    });

    it("hands an edit of the same task to the host when it saves", async () => {
        await session.receive(new ElementTemplateFileQuery('{"id":"a"}', undefined, 1));
        session.edit('{"id":"saved"}');

        await session.respondToFlush(new FlushDocumentQuery(7, false));

        expect(posted.at(-1)).toEqual(
            new DocumentFlushedCommand(7, '{"id":"saved"}', "flushed", 1),
        );
    });

    it("holds the injected lock while a destructive save exports the pending edit", async () => {
        await session.receive(new ElementTemplateFileQuery('{"id":"a"}', undefined, 1));
        session.edit('{"id":"closing"}');

        await session.respondToFlush(new FlushDocumentQuery(8, true));

        expect(posted.at(-1)).toEqual(
            new DocumentFlushedCommand(8, '{"id":"closing"}', "flushed", 1),
        );
        expect(flushLock.acquire).toHaveBeenCalledOnce();
        expect(flushLock.release).not.toHaveBeenCalled();
    });

    it("tells the host it has nothing to save before the file arrived", async () => {
        await session.respondToFlush(new FlushDocumentQuery(1, false));

        expect(posted).toEqual([new DocumentFlushedCommand(1, undefined, "unavailable")]);
    });
});
