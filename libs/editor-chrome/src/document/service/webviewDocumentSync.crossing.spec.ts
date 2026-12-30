import type { ImportCadence, OwnEditTexts } from "@miragon/bpmn-modeler-types/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    DocumentFlushedCommand,
    FlushDocumentQuery,
    LogErrorCommand,
    SyncDocumentCommand,
} from "@miragon/bpmn-modeler-shared";

import { type ReadabilityChange } from "../domain/documentReadability";
import {
    CROSSING_HOLD_MS,
    HIDDEN_IMPORT_FLOOR_MS,
    IMPORT_THROTTLE_MIN_MS,
} from "../domain/importThrottle";
import { WebviewDocumentSync } from "./webviewDocumentSync";

/** Lets every microtask run without advancing a timer, as a task does before the next one starts. */
async function endOfTask(): Promise<void> {
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
}

/**
 * A page that imports into a model and edits it. The log holds its imports,
 * syncs and flush replies in order; `ids` the names of its syncs.
 */
function createPage({ mergingHost = true } = {}) {
    let model = "";
    let typed: string | undefined;
    let importGate: Promise<void> | undefined;
    let rejection: Error | undefined;
    const log: string[] = [];
    const ids: string[] = [];
    const ownEdits: (readonly OwnEditTexts[] | undefined)[] = [];
    const flushLock = { acquire: vi.fn(), release: vi.fn() };
    const readability: ReadabilityChange[] = [];
    const sync = new WebviewDocumentSync(
        {
            postMessage: (message) => {
                if (message instanceof SyncDocumentCommand) {
                    ids.push(message.syncId ?? "none");
                    log.push(`sync ${message.content}@${message.documentRevision}`);
                } else if (message instanceof DocumentFlushedCommand) {
                    log.push(`${message.status} ${message.content ?? "-"}`);
                } else if (message instanceof LogErrorCommand) {
                    log.push(message.message);
                }
            },
        },
        {
            surface: {
                importDocument: async (content, own) => {
                    log.push(`import ${content}`);
                    ownEdits.push(own);
                    await importGate;
                    if (rejection) throw rejection;
                    model = content ?? "";
                },
                exportDocument: async () => model,
                hasPendingInput: () => typed !== undefined,
                flushPendingInput: () => {
                    if (typed === undefined) return;
                    const input = typed;
                    typed = undefined;
                    edit(input);
                },
            },
            flushLock,
            isReady: () => true,
            sendsEditBase: true,
            onReadabilityChanged: (change) => readability.push(change),
        },
    );
    function edit(added: string): void {
        model += added;
        sync.scheduleSync();
    }
    /** A post of the host that names the `settled`th sync of the page. */
    async function post(
        content: string,
        revision: number,
        settled: number,
        cadence: ImportCadence = "shown",
    ): Promise<void> {
        const named = settled === 0 ? null : ids[settled - 1];
        const settledSync = mergingHost ? named : undefined;
        sync.receive(revision, settledSync);
        sync.importOnArrival(content, revision, cadence, settledSync).catch(() => undefined);
        await endOfTask();
    }
    return {
        sync,
        log,
        flushLock,
        post,
        edit: async (added: string) => {
            edit(added);
            await endOfTask();
        },
        type: (input: string) => (typed = input),
        rejectImports: (error: Error | undefined) => (rejection = error),
        /** Holds every import from now on until the returned release. */
        holdImports: () => {
            let open = (): void => {};
            importGate = new Promise((resolve) => {
                open = resolve;
            });
            return async () => {
                importGate = undefined;
                open();
                await endOfTask();
            };
        },
        flush: (destructive = false) => sync.respondToFlush(new FlushDocumentQuery(1, destructive)),
        /** The log since the last call. */
        news: () => log.splice(0),
        /** The page's own texts each import since the last call was handed. */
        ownEdits: () => ownEdits.splice(0),
    };
}

/** A page that showed `A` long enough that no import window is open. */
async function quietPage(options?: { mergingHost?: boolean }) {
    const page = createPage(options);
    await page.post("A", 1, 0);
    await vi.advanceTimersByTimeAsync(5_000);
    page.news();
    return page;
}

/** A page that shows `A` and holds the peer's `AP` since 100 ms after `A`. */
async function pageWithWaitingText(options?: { mergingHost?: boolean }) {
    const page = createPage(options);
    await page.post("A", 1, 0);
    await vi.advanceTimersByTimeAsync(100);
    await page.post("AP", 2, 0);
    page.news();
    return page;
}

const unreadable = Object.assign(new Error("unclosed tag"), { code: "unreadableText" });

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});

afterEach(() => {
    vi.useRealTimers();
});

describe("WebviewDocumentSync with a text that crossed an edit of the page", () => {
    it("waits for the merge and imports only that", async () => {
        const page = await quietPage();
        await page.edit("+me");
        await page.post("AP", 2, 0);
        await vi.advanceTimersByTimeAsync(CROSSING_HOLD_MS - 1);
        expect(page.news()).toEqual(["sync A+me@1"]);

        await page.post("AP+me", 3, 1);

        expect(page.news()).toEqual(["import AP+me"]);
        await vi.runAllTimersAsync();
        expect(page.news()).toEqual([]);
    });

    it("imports the peer's text at the limit, and the late merge at once", async () => {
        const page = await quietPage();
        await page.edit("+me");
        await page.post("AP", 2, 0);
        await vi.advanceTimersByTimeAsync(CROSSING_HOLD_MS);
        expect(page.news()).toEqual(["sync A+me@1", "import AP"]);

        await vi.advanceTimersByTimeAsync(10);
        await page.post("AP+me", 3, 1);

        expect(page.news()).toEqual(["import AP+me"]);
    });

    it("puts off a text that already waits when the page is edited", async () => {
        const page = await pageWithWaitingText();
        await vi.advanceTimersByTimeAsync(100);
        await page.edit("+me");
        await vi.advanceTimersByTimeAsync(CROSSING_HOLD_MS - 1);
        expect(page.news()).toEqual(["sync A+me@1"]);

        await vi.advanceTimersByTimeAsync(1);

        expect(page.news()).toEqual(["import AP"]);
    });

    it("shows a peer's change within the limit, however steadily the page is edited", async () => {
        const page = await pageWithWaitingText();

        for (let elapsed = 0; elapsed < CROSSING_HOLD_MS; elapsed += 100) {
            await page.edit("+");
            await vi.advanceTimersByTimeAsync(100);
        }

        expect(page.news().pop()).toBe("import AP");
    });

    it("holds the merge of an earlier edit while a later one is on its way", async () => {
        const page = await quietPage();
        await page.edit("+1");
        await page.post("AP", 2, 0);
        await page.edit("+2");
        page.news();

        await page.post("AP+1", 3, 1);
        expect(page.news()).toEqual([]);
        await page.post("AP+1+2", 4, 2);

        expect(page.news()).toEqual(["import AP+1+2"]);
    });

    it("keeps the window for a merge that lacks a later edit an import took off", async () => {
        const page = await quietPage();
        await page.edit("+1");
        await page.edit("+2");
        await page.post("AP", 2, 0);
        await vi.advanceTimersByTimeAsync(CROSSING_HOLD_MS);
        page.news();

        await page.post("AP+1", 3, 1);
        expect(page.news()).toEqual([]);
        await page.post("AP+1+2", 4, 2);

        expect(page.news()).toEqual(["import AP+1+2"]);
    });

    it("imports the held text once the host refused the edit", async () => {
        const page = await quietPage();
        await page.edit("+me");
        await page.post("AP", 2, 0);
        page.news();

        await page.post("AP", 2, 1);

        expect(page.news()).toEqual(["import AP"]);
        await vi.runAllTimersAsync();
        expect(page.news()).toEqual([]);
    });

    it("imports a waiting merge at once when the host refuses the edit it lacks", async () => {
        const page = await quietPage();
        await page.edit("+1");
        await page.edit("+2");
        await page.post("AP", 2, 0);
        await vi.advanceTimersByTimeAsync(CROSSING_HOLD_MS);
        await page.post("AP+1", 3, 1);
        page.news();

        await page.post("AP+1", 3, 2);

        expect(page.news()).toEqual(["import AP+1"]);
    });

    it("keeps the window after a refusal that follows the import", async () => {
        const page = await quietPage();
        await page.edit("+me");
        await page.post("AP", 2, 0);
        await vi.advanceTimersByTimeAsync(CROSSING_HOLD_MS);
        await page.post("AP", 2, 1);
        page.news();

        await page.post("APQ", 3, 1);
        expect(page.news()).toEqual([]);
        await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);

        expect(page.news()).toEqual(["import APQ"]);
    });

    it("imports a peer's change to a page whose edit the host took as it arrives", async () => {
        const page = await quietPage();
        await page.edit("+me");
        page.news();

        await page.post("A+meP", 2, 1);

        expect(page.news()).toEqual(["import A+meP"]);
    });

    it("holds a text for an edit made while the import before it ran", async () => {
        const page = await quietPage();
        const release = page.holdImports();
        await page.post("AP", 2, 0);
        page.sync.scheduleSync();
        await page.post("APQ", 3, 0);
        await release();
        page.news();

        await vi.advanceTimersByTimeAsync(CROSSING_HOLD_MS - 1);
        expect(page.news()).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);

        expect(page.news()).toEqual(["import APQ"]);
    });

    it("skips the window once per loss while the texts are unreadable", async () => {
        const page = await quietPage();
        await page.edit("+me");
        await page.post("AP", 2, 0);
        await vi.advanceTimersByTimeAsync(CROSSING_HOLD_MS);
        page.rejectImports(unreadable);
        page.news();

        await page.post("<3", 3, 1);
        await page.post("<4", 4, 1);
        expect(page.news()).toEqual(["import <3"]);
        await vi.advanceTimersByTimeAsync(IMPORT_THROTTLE_MIN_MS);

        expect(page.news()).toEqual(["import <4"]);
    });

    it("keeps a hidden page's windows", async () => {
        const page = createPage();
        await page.post("A", 1, 0, "hidden");
        await page.post("AP", 2, 0, "hidden");
        await vi.advanceTimersByTimeAsync(HIDDEN_IMPORT_FLOOR_MS - 1);
        expect(page.news()).toEqual(["import A"]);

        await page.edit("+me");
        await vi.advanceTimersByTimeAsync(1);

        expect(page.news()).toEqual(["sync A+me@1", "import AP"]);
    });

    it("imports a held text when a drain asks for it", async () => {
        const page = await quietPage();
        await page.edit("+me");
        await page.post("AP", 2, 0);
        page.news();

        await page.sync.flushPendingImports(() => undefined);

        expect(page.news()).toEqual(["import AP"]);
    });

    it("imports the text on arrival from a host that names no settled sync", async () => {
        const page = await quietPage({ mergingHost: false });
        await page.edit("+me");
        page.news();

        await page.post("AP", 2, 0);

        expect(page.news()).toEqual(["import AP"]);
    });
});

describe("WebviewDocumentSync handing its own texts to an import", () => {
    /** A page whose edit the peer's text took off the canvas at the hold's limit. */
    async function pageWithoutItsEdit(options?: { mergingHost?: boolean }) {
        const page = await quietPage(options);
        page.ownEdits();
        await page.edit("+me");
        await page.post("AP", 2, 0);
        await vi.advanceTimersByTimeAsync(CROSSING_HOLD_MS);
        return page;
    }

    it("expects what an edit was made on, then the edit as sent, around a slow merge", async () => {
        const page = await pageWithoutItsEdit();
        await page.post("AP+me", 3, 1);

        expect(page.ownEdits()).toEqual([
            [{ shown: "A+me", expected: "A" }],
            [{ shown: "A", expected: "A+me" }],
        ]);
    });

    it("hands nothing on with a peer's next text while the edit is off the canvas", async () => {
        const page = await pageWithoutItsEdit();
        page.ownEdits();
        await vi.advanceTimersByTimeAsync(5_000);
        await page.post("A", 3, 0);

        expect(page.ownEdits()).toEqual([undefined]);
    });

    it("hands nothing on once a text accounted for the edit", async () => {
        const page = await pageWithoutItsEdit();
        await page.post("AP+me", 3, 1);
        page.ownEdits();
        await vi.advanceTimersByTimeAsync(5_000);
        await page.post("AP", 4, 1);

        expect(page.ownEdits()).toEqual([undefined]);
    });

    it("hands nothing on once the host refused the edit it took off", async () => {
        const page = await pageWithoutItsEdit();
        page.ownEdits();
        await page.post("AP", 2, 1);
        await vi.advanceTimersByTimeAsync(5_000);
        await page.post("APQ", 3, 1);

        expect(page.ownEdits()).toEqual([undefined]);
    });

    it("hands nothing on with a merge that comes in time", async () => {
        const page = await quietPage();
        page.ownEdits();
        await page.edit("+me");
        await page.post("AP", 2, 0);
        await page.post("AP+me", 3, 1);

        expect(page.ownEdits()).toEqual([undefined]);
    });

    it("keeps the texts while the page cannot read the peer's", async () => {
        const page = await quietPage();
        page.ownEdits();
        await page.edit("+me");
        page.rejectImports(unreadable);
        await page.post("A<", 2, 0);
        await vi.advanceTimersByTimeAsync(CROSSING_HOLD_MS);
        page.rejectImports(undefined);
        page.ownEdits();
        await page.post("AP", 3, 0);
        await vi.advanceTimersByTimeAsync(CROSSING_HOLD_MS);

        expect(page.ownEdits()).toEqual([[{ shown: "A+me", expected: "A" }]]);
    });

    it("hands nothing on from a host that names no settled sync", async () => {
        const page = await pageWithoutItsEdit({ mergingHost: false });

        expect(page.ownEdits()).toEqual([undefined]);
    });
});

describe("WebviewDocumentSync asked to flush while a host text waits", () => {
    it.each([
        { flush: "save", destructive: false },
        { flush: "destructive flush", destructive: true },
    ])("sends typed input before it answers a $flush", async ({ destructive }) => {
        const page = await pageWithWaitingText();
        page.type("+typed");

        await page.flush(destructive);

        expect(page.news()).toEqual(["sync A+typed@1", "host-updated -"]);
        expect(page.flushLock.acquire).toHaveBeenCalledTimes(destructive ? 1 : 0);
    });

    it("sends an edit whose export still runs before it answers", async () => {
        const page = await pageWithWaitingText();
        page.sync.scheduleSync();

        await page.flush();

        expect(page.news()).toEqual(["sync A@1", "host-updated -"]);
    });

    it("answers at once with nothing to send", async () => {
        const page = await pageWithWaitingText();

        await page.flush();

        expect(page.news()).toEqual(["host-updated -"]);
    });

    it("sends the input of a flush whose export a push overtook before it answers", async () => {
        const page = await quietPage();
        page.type("+typed");

        const flushing = page.flush();
        await page.post("AP", 2, 0);
        await flushing;

        expect(page.news()).toEqual(["sync A+typed@1", "host-updated -"]);
    });

    // A host that merges nothing would drop the input as stale.
    it("leaves typed input in its debounce for a host that names no settled sync", async () => {
        const page = await pageWithWaitingText({ mergingHost: false });
        page.type("+typed");

        await page.flush();

        expect(page.news()).toEqual(["host-updated -"]);
        expect(page.sync.hasPendingSync()).toBe(true);
    });

    // Applied to the old model, the input would go with it.
    it("leaves typed input to the import that runs", async () => {
        const page = await quietPage();
        const release = page.holdImports();
        await page.post("AP", 2, 0);
        page.type("+typed");
        page.news();

        await page.flush();

        expect(page.news()).toEqual(["host-updated -"]);
        expect(page.sync.hasPendingSync()).toBe(true);
        await release();
    });

    it("leaves typed input in its debounce while the page cannot read the document", async () => {
        const page = await quietPage();
        page.rejectImports(unreadable);
        await page.post("<2", 2, 0);
        page.type("+typed");
        page.news();

        await page.flush();

        expect(page.news()).toEqual(["host-updated -"]);
    });
});
